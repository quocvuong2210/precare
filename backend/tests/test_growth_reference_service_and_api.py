import uuid
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.deps import get_current_user, get_db
from app.api.growth_reference import (
    evaluate_measurement,
    get_growth_reference_curve,
    get_growth_reference_point,
    router as growth_reference_router,
)
from app.core.database import Base
from app.models.growth_reference import GrowthReference
from app.models.user import User
from app.schemas.growth_reference import ZScoreEvaluateRequest
from app.services.growth_reference_seeder import DEFAULT_VERSION, seed_growth_references
from app.services.growth_reference_service import (
    calculate_zscore_and_percentile,
    calculate_zscore_from_lms,
    classify_percentile,
    normal_cdf,
)


@pytest.fixture()
def db_session():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine, tables=[GrowthReference.__table__])
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    session = TestingSessionLocal()
    seed_growth_references(session)
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


@pytest.fixture()
def fake_user():
    return User(
        id=uuid.uuid4(),
        email="doctor@example.com",
        password_hash="x",
        full_name="BS. Test",
        role="doctor",
        is_active=True,
    )


def test_normal_cdf_and_zscore_math():
    assert normal_cdf(0.0) == pytest.approx(0.5)
    assert normal_cdf(1.2815515655446004) == pytest.approx(0.90, abs=1e-6)
    assert normal_cdf(-1.8807936081512509) == pytest.approx(0.03, abs=1e-6)

    # Normal (L=1.0)
    z_norm, p_norm = calculate_zscore_and_percentile(110.0, 1.0, 100.0, 0.1)
    assert z_norm == pytest.approx(1.0)
    assert p_norm == pytest.approx(84.13)

    # Log-normal (L=0.0)
    z_log = calculate_zscore_from_lms(1000.0, 0.0, 1000.0, 0.115)
    assert z_log == pytest.approx(0.0)

    # General Box-Cox (L=0.5)
    z_box, p_box = calculate_zscore_and_percentile(100.0, 0.5, 100.0, 0.1)
    assert z_box == pytest.approx(0.0)
    assert p_box == pytest.approx(50.0)


def test_classify_percentile_boundaries():
    assert classify_percentile(2.9) == "below_p3"
    assert classify_percentile(3.0) == "p3_to_p10"
    assert classify_percentile(9.9) == "p3_to_p10"
    assert classify_percentile(10.0) == "normal"
    assert classify_percentile(90.0) == "normal"
    assert classify_percentile(90.1) == "above_p90"
    assert classify_percentile(97.0) == "above_p90"
    assert classify_percentile(97.1) == "above_p97"


def test_get_point_and_curves_handlers(db_session, fake_user):
    point = get_growth_reference_point(
        standard="intergrowth_21st",
        metric="hc",
        ga_days=140,
        version=DEFAULT_VERSION,
        db=db_session,
        current_user=fake_user,
    )
    assert point.standard == "intergrowth_21st"
    assert point.metric == "hc"
    assert point.ga_days == 140
    assert point.unit == "mm"
    assert float(point.p3) < float(point.p10) < float(point.p50) < float(point.p90) < float(point.p97)

    # Out of range -> 404
    with pytest.raises(HTTPException) as exc_404:
        get_growth_reference_point(
            standard="intergrowth_21st",
            metric="crl",
            ga_days=200,
            version=DEFAULT_VERSION,
            db=db_session,
            current_user=fake_user,
        )
    assert exc_404.value.status_code == 404

    # Curves with range filter
    curve = get_growth_reference_curve(
        standard="hadlock",
        metric="efw",
        min_ga_days=210,
        max_ga_days=224,
        version=DEFAULT_VERSION,
        db=db_session,
        current_user=fake_user,
    )
    assert curve.unit == "g"
    assert len(curve.points) == 15
    assert curve.points[0].ga_days == 210
    assert curve.points[-1].ga_days == 224

    # Invalid range -> 422
    with pytest.raises(HTTPException) as exc_422:
        get_growth_reference_curve(
            standard="hadlock",
            metric="efw",
            min_ga_days=250,
            max_ga_days=200,
            version=DEFAULT_VERSION,
            db=db_session,
            current_user=fake_user,
        )
    assert exc_422.value.status_code == 422


@pytest.mark.parametrize(
    ("metric", "median"),
    [("bpd", 33), ("hc", 123), ("ac", 103), ("fl", 19), ("efw", 144)],
)
def test_who_reference_curves_cover_the_same_days(db_session, fake_user, metric, median):
    result = get_growth_reference_curve(
        standard="who_2017", metric=metric, min_ga_days=None, max_ga_days=None,
        version=DEFAULT_VERSION, db=db_session, current_user=fake_user,
    )
    assert [point.ga_days for point in result.points] == list(range(98, 281))
    point = result.points[112 - 98]
    assert point.p50 == median
    assert (point.l_value, point.m_value, point.s_value) == (None, None, None)


def test_who_weight_percentile_uses_the_exam_day_and_keeps_unpublished_tails_null(db_session, fake_user):
    point = get_growth_reference_point(
        standard="who_2017", metric="efw", ga_days=115, version=DEFAULT_VERSION,
        db=db_session, current_user=fake_user,
    )
    assert point.p50 == 159
    assert point.p10 == pytest.approx(137.2857)
    assert point.p90 == pytest.approx(183.5714)
    for value, percentile, classification in [
        (159, 50, "normal"),
        (90, None, "below_p3"),
        (250, None, "above_p97"),
    ]:
        result = evaluate_measurement(
            payload=ZScoreEvaluateRequest(standard="who_2017", metric="efw", ga_days=115, value=value),
            db=db_session, current_user=fake_user,
        )
        assert result["percentile"] == percentile
        assert result["z_score"] == (0 if percentile == 50 else None)
        assert result["classification"] == classification

    # The published WHO BPD table ties P5 and P10 at 24 mm on this day.
    boundary = evaluate_measurement(
        payload=ZScoreEvaluateRequest(standard="who_2017", metric="bpd", ga_days=98, value=24),
        db=db_session, current_user=fake_user,
    )
    assert boundary["percentile"] == 10
    assert boundary["classification"] == "normal"


def test_evaluate_measurement_handler(db_session, fake_user):
    point = get_growth_reference_point(
        standard="intergrowth_21st",
        metric="efw",
        ga_days=224,
        version=DEFAULT_VERSION,
        db=db_session,
        current_user=fake_user,
    )

    # At median -> z_score ~ 0, percentile ~ 50, normal
    res_med = evaluate_measurement(
        payload=ZScoreEvaluateRequest(
            standard="intergrowth_21st",
            metric="efw",
            ga_days=224,
            value=float(point.p50),
        ),
        db=db_session,
        current_user=fake_user,
    )
    assert res_med["z_score"] == pytest.approx(0.0, abs=0.02)
    assert res_med["percentile"] == pytest.approx(50.0, abs=0.5)
    assert res_med["classification"] == "normal"

    # Below p3 -> below_p3
    res_low = evaluate_measurement(
        payload=ZScoreEvaluateRequest(
            standard="intergrowth_21st",
            metric="efw",
            ga_days=224,
            value=float(point.p3) * 0.9,
        ),
        db=db_session,
        current_user=fake_user,
    )
    assert res_low["classification"] == "below_p3"

    # Above p97 -> above_p97
    res_high = evaluate_measurement(
        payload=ZScoreEvaluateRequest(
            standard="hadlock",
            metric="ac",
            ga_days=224,
            value=450.0,
        ),
        db=db_session,
        current_user=fake_user,
    )
    assert res_high["classification"] == "above_p97"


@pytest.fixture()
def api_client(db_session, fake_user):
    test_app = FastAPI()
    test_app.include_router(growth_reference_router, prefix="/api/v1/growth-references")

    def _override_get_db():
        try:
            yield db_session
        finally:
            pass

    test_app.dependency_overrides[get_db] = _override_get_db
    test_app.dependency_overrides[get_current_user] = lambda: fake_user

    with TestClient(test_app) as client:
        yield client

    test_app.dependency_overrides.clear()


def test_evaluate_batch_32w_returns_ranges_and_percentiles(api_client):
    response = api_client.post(
        "/api/v1/growth-references/evaluate-batch",
        json={
            "ga_days": 226,
            "standard": "intergrowth_21st",
            "metrics": {
                "crl": None,
                "bpd": 76.33,
                "hc": 277.5,
                "ac": 258.3,
                "fl": 55.43,
                "efw": 1461,
            },
        },
    )
    assert response.status_code == 200
    data = response.json()
    assert data["ga_days"] == 226
    assert data["standard"] == "intergrowth_21st"

    bpd = data["results"]["bpd"]
    assert bpd["available"] is True
    assert bpd["unit"] == "mm"
    assert bpd["p3"] < bpd["p10"] < bpd["p50"] < bpd["p90"] < bpd["p97"]
    assert bpd["percentile"] is not None
    assert bpd["z_score"] is not None
    assert bpd["classification"] in {"below_p3", "p3_to_p10", "normal", "above_p90", "above_p97"}

    efw = data["results"]["efw"]
    assert efw["available"] is True
    assert efw["unit"] == "g"
    assert efw["percentile"] is not None

    crl = data["results"]["crl"]
    assert crl["available"] is False


def test_evaluate_batch_first_trimester_crl(api_client):
    response = api_client.post(
        "/api/v1/growth-references/evaluate-batch",
        json={
            "ga_days": 70,
            "standard": "intergrowth_21st",
            "metrics": {
                "crl": 35.0,
                "efw": None,
            },
        },
    )
    assert response.status_code == 200
    data = response.json()
    crl = data["results"]["crl"]
    assert crl["available"] is True
    assert crl["unit"] == "mm"
    assert crl["percentile"] is not None

    efw = data["results"]["efw"]
    assert efw["available"] is False

    # Omitted metric within window still returns reference range without z_score/percentile
    assert "bpd" in data["results"]
    if data["results"]["bpd"]["available"]:
        assert data["results"]["bpd"]["p10"] < data["results"]["bpd"]["p90"]
        assert data["results"]["bpd"]["z_score"] is None
        assert data["results"]["bpd"]["percentile"] is None


def test_evaluate_batch_invalid_ga_returns_422(api_client):
    response = api_client.post(
        "/api/v1/growth-references/evaluate-batch",
        json={
            "ga_days": 5,
            "standard": "intergrowth_21st",
            "metrics": {"bpd": 50.0},
        },
    )
    assert response.status_code == 422


def test_evaluate_batch_mid_second_trimester_efw_uses_hadlock_fallback(api_client):
    """EFW at 18w (126 days) should fall back to Hadlock when intergrowth_21st starts at 22w."""
    response = api_client.post(
        "/api/v1/growth-references/evaluate-batch",
        json={
            "ga_days": 126,
            "standard": "intergrowth_21st",
            "metrics": {"bpd": 41.0, "efw": 220.0},
        },
    )
    assert response.status_code == 200
    body = response.json()
    efw = body["results"]["efw"]
    assert efw["available"] is True
    assert efw["unit"] == "g"
    assert efw["p10"] < efw["p90"]
    assert efw["percentile"] is not None

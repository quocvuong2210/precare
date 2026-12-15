-- Fictional second-trimester record for local Docker Compose.
DO $seed$
DECLARE
    demo_doctor_id uuid;
    demo_patient_id uuid;
    demo_profile_id uuid;
    demo_lmp date := (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 182;
BEGIN
    SELECT id INTO demo_doctor_id
    FROM users
    WHERE role = 'doctor' AND is_active IS TRUE
    ORDER BY (email = 'doctor@example.com') DESC, created_at, id
    LIMIT 1;

    IF demo_doctor_id IS NULL THEN
        RAISE NOTICE 'Second-trimester record skipped because no active doctor was found';
        RETURN;
        RETURN;
    END IF;

    INSERT INTO users (email, password_hash, full_name, role, is_active)
    VALUES (
        'hanhnguyen@example.com', crypt('password123', gen_salt('bf', 10)),
        'Nguyễn Thị Hạnh', 'pregnant_woman', TRUE
    )
    ON CONFLICT (email) DO NOTHING
    RETURNING id INTO demo_patient_id;

    IF demo_patient_id IS NULL THEN
        UPDATE users
        SET full_name = 'Nguyễn Thị Hạnh'
        WHERE email = 'hanhnguyen@example.com'
          AND role = 'pregnant_woman'
          AND full_name = 'Nguyễn Thị Hạnh (Demo)';

        UPDATE checkups AS visit
        SET notes = substr(visit.notes, length('Demo | ') + 1)
        FROM pregnancy_profiles AS profile
        JOIN users AS patient ON patient.id = profile.patient_id
        WHERE patient.email = 'hanhnguyen@example.com'
          AND patient.role = 'pregnant_woman'
          AND visit.pregnancy_profile_id = profile.id
          AND visit.checkup_date = profile.lmp + visit.gestational_age_days
          AND visit.notes IN (
              'Demo | CRL 15.8 mm', 'Demo | CRL 24.4 mm', 'Demo | CRL 40.2 mm',
              'Demo | CRL 54.8 mm | NT 1.30 mm', 'Demo | CRL 75.0 mm', 'Demo | Siêu âm quý 2'
          );
        RETURN;
    END IF;

    INSERT INTO pregnancy_profiles (
        patient_id, primary_doctor_id, lmp, q1_ultrasound_date,
        q1_gestational_weeks, q1_gestational_days, crl_mm, edd, status
    )
    VALUES (
        demo_patient_id, demo_doctor_id, demo_lmp, demo_lmp + 84,
        12, 0, 54.8, demo_lmp + 280, 'active'
    )
    RETURNING id INTO demo_profile_id;

    WITH measurements (ga_days, notes, bpd, hc, ac, fl, efw) AS (
        VALUES
            (56, 'CRL 15.8 mm', NULL, NULL, NULL, NULL, NULL),
            (63, 'CRL 24.4 mm', NULL, NULL, NULL, NULL, NULL),
            (77, 'CRL 40.2 mm', NULL, NULL, NULL, NULL, NULL),
            (84, 'CRL 54.8 mm | NT 1.30 mm', NULL, NULL, NULL, NULL, NULL),
            (95, 'CRL 75.0 mm', NULL, NULL, NULL, NULL, NULL),
            (112, 'Siêu âm quý 2', 35.2, 123.4, 100.6, 19.8, 152),
            (140, 'Siêu âm quý 2', 48.5, 174.0, 149.0, 31.5, 325),
            (161, 'Siêu âm quý 2', 58.0, 208.9, 181.9, 39.3, 597)
    ),
    visits AS (
        INSERT INTO checkups (
            pregnancy_profile_id, doctor_id, checkup_date, gestational_age_days, notes
        )
        SELECT demo_profile_id, demo_doctor_id, demo_lmp + ga_days, ga_days, notes
        FROM measurements
        RETURNING id, gestational_age_days
    )
    INSERT INTO biometric_data (
        pregnancy_profile_id, checkup_id, gestational_age_days, bpd, hc, ac, fl, efw,
        status, verified_by
    )
    SELECT demo_profile_id, v.id, v.gestational_age_days, m.bpd, m.hc, m.ac, m.fl, m.efw,
           'verified', demo_doctor_id
    FROM visits v
    JOIN measurements m ON m.ga_days = v.gestational_age_days
    WHERE m.bpd IS NOT NULL;
END;
$seed$;

from fastapi import Request
from fastapi.responses import JSONResponse


class RecordAccessError(Exception):
    """A request cannot access or change the requested clinical record."""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


async def handle_record_access_error(request: Request, exc: RecordAccessError) -> JSONResponse:
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})

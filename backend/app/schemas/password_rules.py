def validate_safe_password(value: str) -> str:
    """Validate that a password contains no whitespace and only ASCII characters."""
    if not value or any(ch.isspace() for ch in value):
        raise ValueError("Mật khẩu không được chứa khoảng trắng")
    if not value.isascii():
        raise ValueError("Mật khẩu chỉ được sử dụng ký tự tiếng Anh (ASCII), không chứa dấu")
    return value

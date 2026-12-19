def like_safe(text: str) -> str:
    """Search words taken literally: % and _ (and the escape itself) match only themselves in a LIKE."""
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")

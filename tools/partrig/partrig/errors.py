class ToolError(Exception):
    """A tool error with a spec 5-3 code. Returned as a result envelope, never raised to the client."""

    def __init__(self, code: str, message: str, details: dict | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details or {}

    def as_dict(self) -> dict:
        return {"code": self.code, "message": self.message, "details": self.details}


def not_found(kind: str, name, choices) -> ToolError:
    return ToolError("E_NOT_FOUND", f"no {kind} {name!r}",
                     {"kind": kind, "name": name, "choices": sorted(str(c) for c in choices)})


def bad_args(field: str, reason: str) -> ToolError:
    return ToolError("E_ARGS", f"{field}: {reason}", {"field": field, "reason": reason})

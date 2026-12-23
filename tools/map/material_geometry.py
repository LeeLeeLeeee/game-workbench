"""The settings of a finished material a room uses."""


def valid_settings(value):
    return (isinstance(value, dict) and type(value.get("tileSize")) is int and 8 <= value["tileSize"] <= 64
            and value.get("repeat") in ("horizontal", "vertical", "both")
            and type(value.get("variants")) is int and 1 <= value["variants"] <= 5
            and value.get("view", "side") in ("side", "top-down", "quarter")
            and value.get("variantSource", "swatch") == "swatch")

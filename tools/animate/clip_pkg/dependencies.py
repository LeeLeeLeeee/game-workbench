"""Image dependencies, guarded so the CLI can report missing packages in status.json."""

IMPORT_ERROR = ""
try:
    import numpy as np
    from PIL import Image, ImageSequence

    import clean
    import material
    import pixel
    import quality
    from pixel import HEIGHT_TOL, darkest, figure_height
except ImportError as error:
    np = Image = ImageSequence = clean = material = pixel = quality = HEIGHT_TOL = darkest = figure_height = None
    IMPORT_ERROR = str(error)

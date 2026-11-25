"""Registered-asset animation commands."""
import sys
from pathlib import Path


TOOLS = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(TOOLS / "make"))
sys.path.append(str(TOOLS))
sys.path.append(str(TOOLS / "partrig"))

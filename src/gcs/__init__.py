"""ATLAS Ground Control Station backend package."""

import os

# Force MAVLink 2.0 + ArduPilot dialect before pymavlink imports anywhere
os.environ.setdefault("MAVLINK20", "1")
os.environ.setdefault("MAVLINK_DIALECT", "ardupilotmega")

__version__ = "0.2.0"

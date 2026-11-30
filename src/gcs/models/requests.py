"""Pydantic HTTP request payload schemas."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class CommandRequest(BaseModel):
    sysid: int = Field(default=1, ge=1, le=254)
    action: Literal["arm", "disarm", "force_disarm", "set_mode", "takeoff", "land", "rtl"]
    mode: str | None = None
    altitude_m: float = Field(default=5.0, ge=0.5, le=120.0)


class ConnectRequest(BaseModel):
    connection: str = Field(min_length=2, max_length=120)
    baud: int = Field(default=57600, ge=1200, le=3000000)

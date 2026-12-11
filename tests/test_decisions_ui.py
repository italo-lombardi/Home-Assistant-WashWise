"""Entity-side tests for the F-022 / F-064 decisions (device classes, translated states)."""

from __future__ import annotations

from unittest.mock import MagicMock

from homeassistant.components.sensor import SensorDeviceClass
from homeassistant.const import UnitOfPrecipitationDepth

from custom_components.washwise.const import BAD_CONDITION_SEVERITY
from custom_components.washwise.sensor import (
    MeasuredRainMmSensor,
    PrecipTotalMmSensor,
    RainGaugeThresholdSensor,
    WorstConditionSensor,
)

from .test_sensor import _make_coordinator, _make_decision, _make_entry


def _coord() -> MagicMock:
    return _make_coordinator(_make_decision())


def test_measured_rain_sensor_is_precipitation_in_mm() -> None:
    """F-022: precipitation device class lets HA show the gauge in the user's unit."""
    sensor = MeasuredRainMmSensor(_coord(), _make_entry())
    assert sensor.device_class == SensorDeviceClass.PRECIPITATION
    assert sensor.native_unit_of_measurement == UnitOfPrecipitationDepth.MILLIMETERS


def test_rain_gauge_threshold_sensor_is_precipitation_in_mm() -> None:
    """F-022: the threshold is a depth too, so it follows the same unit conversion."""
    sensor = RainGaugeThresholdSensor(_coord(), _make_entry())
    assert sensor.device_class == SensorDeviceClass.PRECIPITATION
    assert sensor.native_unit_of_measurement == UnitOfPrecipitationDepth.MILLIMETERS


def test_forecast_rainfall_total_sensor_is_precipitation_in_mm() -> None:
    """F-022: forecast rainfall total is a depth, shown in the user's unit."""
    sensor = PrecipTotalMmSensor(_coord(), _make_entry())
    assert sensor.device_class == SensorDeviceClass.PRECIPITATION
    assert sensor.native_unit_of_measurement == UnitOfPrecipitationDepth.MILLIMETERS


def test_worst_condition_sensor_is_translatable_enum() -> None:
    """F-064: worst_condition is an ENUM over every value it can emit, so states translate."""
    sensor = WorstConditionSensor(_coord(), _make_entry())
    assert sensor.device_class == SensorDeviceClass.ENUM
    assert set(sensor.options or []) == set(BAD_CONDITION_SEVERITY)

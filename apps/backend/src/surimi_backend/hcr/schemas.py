"""Request and response models for harvest control rules (biomass in kg, ADR 0022)."""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field, field_validator

from surimi_backend.catalog.schemas import DEPRECATED, KIND_DESCRIPTION, EntryKind, MemberSpeciesOut

# The protocol's bounds (`buf.validate` on `surimi.v1.TargetFishingMortality`,
# SURIMI-protocol `250f617`): biomass in (0, 3.3e12] kg, f_max in (0, 100].
# The limit and the base are not compared: a base at or below the limit is a
# valid all-or-nothing rule in the fisheries authority (see the HCR README).
MAX_BIOMASS_KG = 3.3e12
MAX_F = 100.0
# `start_year` (SURIMI-protocol #121, 2026-12-18): `int32`, `gt: 0`. A
# calendar year; the run's own range is checked when an experiment is built.
MAX_YEAR = 9999
START_YEAR_DESCRIPTION = (
    "The fishing season (calendar year, for example 2025) from which the rule applies. "
    "Optional: omitted or null, it is not sent and the rule applies from the start of the "
    "run. On an experiment it must lie within the run, from the scenario's start year to "
    "the year of the last simulated month"
)
# More than any scenario has HCR-eligible entries (northwestern_med: 6).
MAX_RULES = 200
# Configurations per user and scenario: keeps the list answer small.
MAX_CONFIGURATIONS = 50

SpeciesCode = Field(min_length=1, max_length=20, pattern=r"^[A-Za-z0-9_]+$", examples=["HKE"])


class HcrValues(BaseModel):
    biomass_limit_kg: float = Field(
        gt=0, le=MAX_BIOMASS_KG, description="Kilograms, at most 3.3e12", examples=[4000000.0]
    )
    biomass_base_kg: float = Field(
        gt=0,
        le=MAX_BIOMASS_KG,
        description=(
            "Kilograms, at most 3.3e12. Normally above the limit; at or below it the rule "
            "is all-or-nothing: f_max above the limit, no fishing at or below it"
        ),
        examples=[16000000.0],
    )
    f_max: float = Field(gt=0, le=MAX_F, description="At most 100", examples=[0.3])
    start_year: int | None = Field(
        default=None,
        ge=1,
        le=MAX_YEAR,
        description=START_YEAR_DESCRIPTION,
        examples=[2025],
    )


class HcrIn(HcrValues):
    species_code: str = SpeciesCode
    life_stage: str = Field(
        default="",
        max_length=30,
        description="As in the catalog; empty when the species has no life stage. "
        "Compared case-insensitively",
        examples=["adult"],
    )


class HcrRuleOut(BaseModel):
    species_code: str = Field(examples=["HKE"])
    life_stage: str = Field(examples=["adult"])
    biomass_limit_kg: float = Field(examples=[4000000.0])
    biomass_base_kg: float = Field(examples=[16000000.0])
    f_max: float = Field(examples=[0.3])
    start_year: int | None = Field(
        default=None, description=START_YEAR_DESCRIPTION, examples=[2025]
    )
    eligible: bool = Field(
        description="False when the scenario's catalog no longer accepts an HCR for this "
        "entry; such a rule is kept but refused when an experiment is submitted",
        examples=[True],
    )
    kind: EntryKind = Field(description=KIND_DESCRIPTION, examples=["species"])
    species_name: str | None = Field(
        description="species: English name (FAO ASFIS); functional_group: the group's name",
        examples=["European hake"],
    )
    functional_group: str | None = Field(
        default=None,
        description="Deprecated, always null (ADR 0029): see `kind` and `members`",
        examples=[None],
        json_schema_extra=DEPRECATED,
    )
    members: list[MemberSpeciesOut] = Field(
        default_factory=list,
        description="The species of a functional group; empty for a species entry",
    )


class HcrConfigurationIn(BaseModel):
    """A named set of rules for one scenario."""

    name: str = Field(
        min_length=1,
        max_length=100,
        description="Unique among your configurations for the scenario, compared without case",
        examples=["Cautious hake and tuna"],
    )
    rules: list[HcrIn] = Field(
        default_factory=list,
        max_length=MAX_RULES,
        description="Biomass in kg. One rule per species entry; may be empty",
    )

    @field_validator("name")
    @classmethod
    def _strip(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("name must not be blank")
        return value


class HcrConfigurationOut(BaseModel):
    id: uuid.UUID
    scenario_name: str = Field(examples=["northwestern_med"])
    name: str = Field(examples=["Cautious hake and tuna"])
    rules: list[HcrRuleOut]
    created_at: datetime
    updated_at: datetime


class HcrConfigurationListOut(BaseModel):
    scenario_name: str = Field(examples=["northwestern_med"])
    configurations: list[HcrConfigurationOut] = Field(
        description="Yours for the scenario, by name; empty when you saved none (there are "
        "no scenario defaults, ADR 0024)"
    )


class AdminHcrConfigurationOut(HcrConfigurationOut):
    """A user's configuration as an admin sees it: read only (ADR 0031)."""

    owner_id: uuid.UUID
    owner_username: str | None = Field(examples=["bob"])
    catalog_read: bool = Field(
        description="false when the scenario's catalog could not be read (a scenario the "
        "controller no longer has, or the controller unreachable): the stored values are "
        "shown, but eligible, kind, species_name and members are then unknown (false, "
        "species, null, empty)",
        examples=[True],
    )


class AdminHcrConfigurationPage(BaseModel):
    items: list[AdminHcrConfigurationOut] = Field(
        description="One page of every user's configurations matching the filters, by "
        "username, scenario and name; empty past the last page"
    )
    total: int = Field(description="All that match the filters, on every page", examples=[132])
    page: int = Field(examples=[1])
    size: int = Field(examples=[50])

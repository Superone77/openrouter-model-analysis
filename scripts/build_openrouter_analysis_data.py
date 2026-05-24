#!/usr/bin/env python3

from __future__ import annotations

import json
from collections import Counter
from pathlib import Path
from statistics import median
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
RAW_PATH = ROOT / "data" / "openrouter_models.json"
OUT_PATH = ROOT / "data" / "openrouter_models_derived.json"


def load_raw() -> dict[str, Any]:
    return json.loads(RAW_PATH.read_text(encoding="utf-8"))


def parse_float(value: Any) -> float | None:
    if value in (None, "", "null"):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def to_per_million(value: Any) -> float | None:
    number = parse_float(value)
    if number is None:
        return None
    if number < 0:
        return None
    return number * 1_000_000


def clean_author(name: str) -> str:
    if ":" in name:
        return name.split(":", 1)[0].strip()
    return name.split()[0].strip()


def extract_series(model: dict[str, Any]) -> str:
    model_name = model.get("name", "")
    if ":" in model_name:
        return model_name.split(":", 1)[1].strip()
    return model_name


def has_parameter(model: dict[str, Any], parameter: str) -> bool:
    return parameter in (model.get("supported_parameters") or [])


def normalize_modalities(model: dict[str, Any]) -> tuple[list[str], list[str]]:
    architecture = model.get("architecture") or {}
    input_modalities = architecture.get("input_modalities") or []
    output_modalities = architecture.get("output_modalities") or []
    return sorted(input_modalities), sorted(output_modalities)


def flatten_provider_rows(model: dict[str, Any]) -> list[dict[str, Any]]:
    variant_groups = model.get("scraped", {}).get("variant_groups") or []
    providers: list[dict[str, Any]] = []
    for group in variant_groups:
        providers.extend(group.get("endpoints") or [])
    return providers


def safe_median(values: list[float | int | None]) -> float | None:
    cleaned = [float(value) for value in values if value is not None]
    if not cleaned:
        return None
    return median(cleaned)


def classify_band(value: float | None, low: float, high: float) -> str | None:
    if value is None:
        return None
    if value < low:
        return "low"
    if value < high:
        return "medium"
    return "high"


def build_provider_record(model: dict[str, Any], endpoint: dict[str, Any]) -> dict[str, Any]:
    routing = endpoint.get("routing_heuristics") or {}
    provider_info = endpoint.get("provider_info") or {}
    data_policy = endpoint.get("data_policy") or provider_info.get("dataPolicy") or {}

    return {
        "id": endpoint.get("id"),
        "model_id": model["id"],
        "model_name": model.get("name"),
        "provider_name": endpoint.get("provider_name") or endpoint.get("provider_display_name"),
        "provider_slug": endpoint.get("provider_slug"),
        "provider_model_id": endpoint.get("provider_model_id"),
        "variant": endpoint.get("variant"),
        "context_length": endpoint.get("context_length"),
        "max_completion_tokens": endpoint.get("max_completion_tokens"),
        "max_prompt_tokens": endpoint.get("max_prompt_tokens"),
        "pricing_display": endpoint.get("display_pricing") or [],
        "prompt_price_per_million": to_per_million((endpoint.get("pricing") or {}).get("prompt")),
        "completion_price_per_million": to_per_million((endpoint.get("pricing") or {}).get("completion")),
        "audio_price_per_million": to_per_million((endpoint.get("pricing") or {}).get("audio")),
        "image_price_per_million": to_per_million((endpoint.get("pricing") or {}).get("image")),
        "web_search_price": parse_float((endpoint.get("pricing") or {}).get("web_search")),
        "input_cache_read_per_million": to_per_million((endpoint.get("pricing") or {}).get("input_cache_read")),
        "input_cache_write_per_million": to_per_million((endpoint.get("pricing") or {}).get("input_cache_write")),
        "throughput_p50": parse_float(routing.get("p50_throughput")),
        "throughput_p50_30m": parse_float(routing.get("p50_throughput_30_minutes")),
        "latency_p50_ms": parse_float(routing.get("p50_latency")),
        "latency_p50_30m_ms": parse_float(routing.get("p50_latency_30_minutes")),
        "tool_success_rate": parse_float(routing.get("tool_finish_reason_request_success_rate")),
        "supports_implicit_caching": bool((endpoint.get("features") or {}).get("supports_implicit_caching")),
        "supports_reasoning": bool(endpoint.get("supports_reasoning")),
        "supports_tool_parameters": bool(endpoint.get("supports_tool_parameters")),
        "moderation_required": bool(endpoint.get("moderation_required")),
        "provider_region": endpoint.get("provider_region"),
        "provider_headquarters": provider_info.get("headquarters"),
        "is_free": bool(endpoint.get("is_free")),
        "retains_prompts": data_policy.get("retainsPrompts"),
        "retention_days": data_policy.get("retentionDays"),
        "training": data_policy.get("training"),
        "training_openrouter": data_policy.get("trainingOpenRouter"),
        "can_publish": data_policy.get("canPublish"),
    }


def build_model_record(model: dict[str, Any], provider_rows: list[dict[str, Any]]) -> dict[str, Any]:
    input_modalities, output_modalities = normalize_modalities(model)
    prompt_price = to_per_million((model.get("pricing") or {}).get("prompt"))
    completion_price = to_per_million((model.get("pricing") or {}).get("completion"))
    provider_count = len(provider_rows)

    representative_latency = safe_median([row.get("latency_p50_ms") for row in provider_rows])
    representative_throughput = safe_median([row.get("throughput_p50") for row in provider_rows])
    representative_success = safe_median([row.get("tool_success_rate") for row in provider_rows])

    cost_components = [value for value in [prompt_price, completion_price] if value is not None]
    base_cost_index = sum(cost_components) / len(cost_components) if cost_components else None

    return {
        "id": model["id"],
        "canonical_slug": model.get("canonical_slug"),
        "name": model.get("name"),
        "author": clean_author(model.get("name", "")),
        "series": extract_series(model),
        "description": model.get("description"),
        "created": model.get("created"),
        "context_length": model.get("context_length"),
        "max_completion_tokens": (model.get("top_provider") or {}).get("max_completion_tokens"),
        "input_modalities": input_modalities,
        "output_modalities": output_modalities,
        "supports_tools": has_parameter(model, "tools"),
        "supports_reasoning": has_parameter(model, "reasoning") or has_parameter(model, "include_reasoning"),
        "supports_structured_outputs": has_parameter(model, "structured_outputs"),
        "supports_prompt_cache": any(
            row.get("supports_implicit_caching") or row.get("input_cache_read_per_million") is not None
            for row in provider_rows
        ),
        "is_free": prompt_price == 0 and completion_price == 0,
        "prompt_price_per_million": prompt_price,
        "completion_price_per_million": completion_price,
        "audio_price_per_million": to_per_million((model.get("pricing") or {}).get("audio")),
        "image_price_per_million": to_per_million((model.get("pricing") or {}).get("image")),
        "web_search_price": parse_float((model.get("pricing") or {}).get("web_search")),
        "knowledge_cutoff": model.get("knowledge_cutoff"),
        "provider_count": provider_count,
        "capability_count": sum(
            [
                has_parameter(model, "tools"),
                has_parameter(model, "reasoning") or has_parameter(model, "include_reasoning"),
                has_parameter(model, "structured_outputs"),
                len(input_modalities) > 1,
            ]
        ),
        "base_cost_index": base_cost_index,
        "provider_coverage_band": classify_band(float(provider_count), 2, 5) if provider_count else "low",
        "latency_band": classify_band(representative_latency, 1500, 4000),
        "throughput_band": classify_band(representative_throughput, 30, 100),
        "representative_latency_ms": representative_latency,
        "representative_throughput": representative_throughput,
        "representative_success_rate": representative_success,
    }


def build_facets(models: list[dict[str, Any]], providers: list[dict[str, Any]]) -> dict[str, Any]:
    authors = sorted({model["author"] for model in models if model.get("author")})
    series = sorted({model["series"] for model in models if model.get("series")})
    input_modalities = sorted({item for model in models for item in model.get("input_modalities", [])})
    output_modalities = sorted({item for model in models for item in model.get("output_modalities", [])})

    def numeric_bounds(values: list[float | int | None]) -> dict[str, float | int | None]:
        cleaned = [value for value in values if value is not None]
        if not cleaned:
            return {"min": None, "max": None}
        return {"min": min(cleaned), "max": max(cleaned)}

    return {
        "authors": authors,
        "series": series,
        "input_modalities": input_modalities,
        "output_modalities": output_modalities,
        "capabilities": [
            "supports_tools",
            "supports_reasoning",
            "supports_structured_outputs",
            "supports_prompt_cache",
        ],
        "ranges": {
            "prompt_price_per_million": numeric_bounds([model.get("prompt_price_per_million") for model in models]),
            "completion_price_per_million": numeric_bounds(
                [model.get("completion_price_per_million") for model in models]
            ),
            "context_length": numeric_bounds([model.get("context_length") for model in models]),
            "provider_count": numeric_bounds([model.get("provider_count") for model in models]),
        },
        "counts": {
            "authors": Counter(model["author"] for model in models if model.get("author")),
            "providers": Counter(
                provider["provider_name"] for provider in providers if provider.get("provider_name")
            ),
        },
    }


def main() -> int:
    raw_payload = load_raw()
    raw_models = raw_payload["models"]

    provider_rows: list[dict[str, Any]] = []
    model_rows: list[dict[str, Any]] = []

    for raw_model in raw_models:
        providers = [build_provider_record(raw_model, endpoint) for endpoint in flatten_provider_rows(raw_model)]
        provider_rows.extend(providers)
        model_rows.append(build_model_record(raw_model, providers))

    payload = {
        "generated_at": raw_payload.get("fetched_at"),
        "source_model_count": raw_payload.get("model_count"),
        "models": model_rows,
        "providers": provider_rows,
        "facets": build_facets(model_rows, provider_rows),
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(OUT_PATH)
    print(f"models={len(model_rows)}")
    print(f"providers={len(provider_rows)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

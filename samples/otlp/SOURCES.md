Both samples are original, synthetic data written for Muestro and released under MIT.

- `catalog.json` is a single [OTLP JSON](https://opentelemetry.io/docs/specs/otlp/#json-protobuf-encoding) trace export with overlapping spans across two services.
- `cache.jsonl` uses the [OpenTelemetry file exporter](https://opentelemetry.io/docs/specs/otel/protocol/file-exporter/) JSON Lines format for two log batches from the same trace.

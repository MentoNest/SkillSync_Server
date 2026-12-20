# API contract testing

`backend/test/api-contract.e2e-spec.ts` protects the public HTTP contract from accidental breaking changes. The executable contract lives in `backend/test/contracts/api-contract.ts`.

## What is checked

1. **OpenAPI coverage:** every documented case must exist in the Swagger/OpenAPI document with the expected HTTP method and path (including the `/api/v1` prefix).
2. **Success envelope:** `success`, `statusCode`, `message`, `data`, `timestamp`, `path`, and `requestId` must be present and correctly shaped.
3. **Pagination envelope:** paginated endpoints must expose `data.items` and `data.meta` inside the standard success envelope.
4. **Error envelope:** validation, not-found, and other errors must return `success: false` with `statusCode`, `error`, `code`, `timestamp`, `path`, and `requestId`; validation errors must include field-level `errors`.
5. **Headers:** JSON content type and `x-request-id` echo behavior are verified on every contract request.

## Running

From `backend/`:

```bash
npm run test:contract
```

The suite uses the dedicated `backend/test/jest-contract.json` configuration so contract tests can run independently of the full e2e suite.

## Changing an API endpoint

- **Backward-compatible additions** (new optional response fields, new endpoints): update the contract fixture and tests if the new behavior should be protected.
- **Breaking changes** (removing fields, changing envelope shape, changing status codes or error codes): add a new version instead of changing `v1`, update the fixture for the new version, and keep existing tests until consumers migrate.
- **Response envelope changes** belong in `ResponseInterceptor` and `AllExceptionsFilter` and must be reflected in both the fixture (`successEnvelope` / `errorEnvelope`) and the e2e suites.

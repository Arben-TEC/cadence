# Contributing

Thanks for your interest in Cadence.

## Before you start

- Open an issue or describe the change you want to make.
- Keep changes small and focused.

## Local workflow

1. Create a branch for your change.
2. Make the change.
3. Run checks before committing:

   ```bash
   npm run check
   ```

4. Commit with a clear message (for example: `fix: ...`, `docs: ...`, `feat: ...`).
5. Open a pull request.

## Security / privacy rules

- Do not commit secrets (`.env`, tokens, passwords, private keys, keystores).
- Do not commit personal data (real emails, local absolute paths, local IPs).
- Do not commit generated builds/artifacts unless explicitly intended for a release.

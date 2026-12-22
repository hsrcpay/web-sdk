# Releasing (maintainers)

[release-please](https://github.com/googleapis/release-please) does versions, tags and the changelog;
`.github/workflows/publish.yml` publishes to npm in the same run.

1. Merge into `main` with a conventional-commit title: `fix:` patch, `feat:` minor, `feat!:` minor below 1.0.0, else
   major.
2. The workflow opens or updates one release pull request.
3. Merging it creates the `vX.Y.Z` tag and the GitHub release and publishes the package.

## Requirements

- npm trusted publishing (OIDC), no npm token. Trusted publisher of `@hsrcpay/web` on npmjs.com: GitHub Actions,
  organization `hsrcpay`, repository `web-sdk`, workflow `publish.yml`, environment `npm`, allowed action
  `npm publish`. A new trusted publisher expires unless a release is published with it within 2 days.
- GitHub environment `npm`, limited to the `main` branch.
- npm takes a trusted publisher only for a package that exists: publish `0.0.0` once by hand
  (`npm login`, `npm publish --access public`), add the trusted publisher, then merge the first release pull request.

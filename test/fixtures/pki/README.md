# Test certificates

**Everything here is made up and public. The keys protect nothing, no one trusts the certificates,
and nothing outside this repository's tests may use them.** A scanner that reports a private key in
this folder has found test data.

The two `.key.pem` files are copies from [`tools/fixtures/keys/`](../../../tools/fixtures/keys/),
where each key is described. The certificates and the `.p12` files (password `test-only`) are
written from them by `pnpm --filter @pdf-editor/fixtures-tool generate`.

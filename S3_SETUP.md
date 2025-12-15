S3 Setup

Add the following environment variables to your `.env` or `.env.deploy` (or copy from `env.docker.example`):

- S3_PROVIDER: `s3` (or `minio` for S3-compatible storage)
- S3_ACCESS_KEY_ID: Your access key
- S3_SECRET_ACCESS_KEY: Your secret key
- S3_REGION: S3 region (e.g., `us-east-1`)
- S3_BUCKET: The bucket name to store files
- S3_ENDPOINT: Optional - S3-compatible endpoint (eg. `http://minio:9000`)
- S3_FORCE_PATH_STYLE: `true` or `false` (useful for MinIO and some S3-compatible providers)

Notes:
- If you set these variables, the server will attempt to initialize an S3 client and use it for file uploads via `storageService`.
- If not set, uploads will continue to use local disk storage as before.
- For local testing with MinIO, set `S3_ENDPOINT` and `S3_FORCE_PATH_STYLE=true`.

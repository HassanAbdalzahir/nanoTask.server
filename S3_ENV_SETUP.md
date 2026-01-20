# S3 Environment Variables Setup

## Required S3 Configuration

All file uploads (task attachments, comment attachments) now **require** S3 configuration. The system will fail if S3 is not properly configured.

### For AWS S3:

```env
S3_PROVIDER=aws
S3_ACCESS_KEY_ID=your_aws_access_key_id
S3_SECRET_ACCESS_KEY=your_aws_secret_access_key
S3_REGION=us-east-1
S3_BUCKET=your-bucket-name
S3_ENDPOINT=
S3_FORCE_PATH_STYLE=false
```

### For MinIO (Local S3-compatible storage):

```env
S3_PROVIDER=minio
S3_ACCESS_KEY_ID=minioadmin
S3_SECRET_ACCESS_KEY=minioadmin
S3_REGION=us-east-1
S3_BUCKET=nanotask
S3_ENDPOINT=http://localhost:9000
S3_FORCE_PATH_STYLE=true
```

### For Other S3-compatible Storage (DigitalOcean Spaces, Backblaze B2, etc.):

```env
S3_PROVIDER=spaces  # or b2, etc.
S3_ACCESS_KEY_ID=your_access_key
S3_SECRET_ACCESS_KEY=your_secret_key
S3_REGION=nyc3  # or your region
S3_BUCKET=your-bucket-name
S3_ENDPOINT=https://nyc3.digitaloceanspaces.com  # your endpoint
S3_FORCE_PATH_STYLE=false
```

## Complete .env Example

```env
# Server Configuration
PORT=3100
NODE_ENV=development

# Database Configuration
DATABASE_URL=postgresql://user:password@localhost:5432/nanotask

# JWT Configuration
JWT_SECRET=CHANGE_THIS_IN_PRODUCTION
JWT_REFRESH_SECRET=CHANGE_REFRESH_SECRET_IN_PRODUCTION

# Client Configuration
CLIENT_URL=http://localhost:3000
APP_URL=http://localhost:3000

# S3 Configuration (REQUIRED)
S3_PROVIDER=aws
S3_ACCESS_KEY_ID=your_aws_access_key_id
S3_SECRET_ACCESS_KEY=your_aws_secret_access_key
S3_REGION=us-east-1
S3_BUCKET=your-bucket-name
S3_ENDPOINT=
S3_FORCE_PATH_STYLE=false

# SMTP Configuration (for email notifications)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-email@gmail.com
SMTP_PASSWORD=your-app-password
SMTP_FROM_EMAIL=your-email@gmail.com
SMTP_FROM_NAME=NanoTask

# Security Configuration
CSRF_SECRET=CHANGE_CSRF_SECRET_IN_PRODUCTION
COOKIE_SECRET=CHANGE_COOKIE_SECRET_IN_PRODUCTION
```

## Important Notes

1. **S3 is now REQUIRED** - The system will throw an error if S3 upload fails. There is no local fallback.
2. **File Structure**: Files are organized in S3 as:
   - Tasks: `nanotask/{workspaceId}/tasks/{year}-{month}/{timestamp}_{filename}`
   - Comments: `nanotask/{workspaceId}/comments/{year}-{month}/{timestamp}_{filename}`
3. **Bucket Permissions**: Ensure your S3 bucket has proper read/write permissions for the access key.
4. **CORS Configuration**: If accessing files directly from the frontend, configure CORS on your S3 bucket.

## Testing S3 Configuration

After setting up your .env file, restart the server. The storage service will log:
- `"S3 client initialized"` if configuration is correct
- `"S3 not configured. File uploads will use local disk."` if configuration is missing (this should not happen now as S3 is required)


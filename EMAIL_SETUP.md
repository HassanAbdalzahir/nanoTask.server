# Email Service Setup Guide

## Overview

The NanoTask backend now includes an SMTP email service that sends notifications for:
1. **Task Assignment**: When a user is assigned a new task
2. **Task Status Change**: When a subordinate updates their task status (notifies their manager)

## Environment Variables

Add the following variables to your `.env` file:

```env
# SMTP Configuration
SMTP_HOST=smtp.gmail.com                    # Your SMTP server host
SMTP_PORT=587                                # SMTP port (587 for TLS, 465 for SSL)
SMTP_SECURE=false                            # true for port 465 (SSL), false for other ports
SMTP_USER=your-email@gmail.com              # Your SMTP username/email
SMTP_PASSWORD=your-app-password             # Your SMTP password or app password
SMTP_FROM_EMAIL=                            # Email address to send from (optional, defaults to SMTP_USER - IMPORTANT: must match SMTP_USER domain or be authorized)
SMTP_FROM_NAME=NanoTask                     # Display name for emails (optional, defaults to "NanoTask")
APP_URL=http://localhost:3000               # Your application URL for email links (optional, defaults to CLIENT_URL)
```

## Popular SMTP Providers

### Gmail

1. Enable 2-Step Verification on your Google account
2. Generate an App Password:
   - Go to Google Account → Security → 2-Step Verification → App passwords
   - Create a new app password for "Mail"
   - Use this password in `SMTP_PASSWORD`

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-email@gmail.com
SMTP_PASSWORD=your-16-char-app-password
```

### Outlook/Hotmail

```env
SMTP_HOST=smtp-mail.outlook.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-email@outlook.com
SMTP_PASSWORD=your-password
```

### SendGrid

```env
SMTP_HOST=smtp.sendgrid.net
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=apikey
SMTP_PASSWORD=your-sendgrid-api-key
```

### Mailtrap (Testing/Development)

```env
SMTP_HOST=sandbox.smtp.mailtrap.io
SMTP_PORT=2525
SMTP_SECURE=false
SMTP_USER=your-mailtrap-username
SMTP_PASSWORD=your-mailtrap-password
```

### AWS SES

```env
SMTP_HOST=email-smtp.us-east-1.amazonaws.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-ses-smtp-username
SMTP_PASSWORD=your-ses-smtp-password
```

## Testing the Email Service

The email service will automatically:
- Log a warning if SMTP is not configured (emails will be skipped)
- Send emails when tasks are assigned or status changes occur
- Log errors if email sending fails (without breaking the main flow)

## Email Templates

### Task Assignment Email

Sent to users when they are assigned a new task. Includes:
- Task title and description
- Created by information
- Deadline (if set)
- Link to view the task

### Task Status Change Email

Sent to managers when their subordinate updates a task status. Includes:
- Task title
- New status
- Who updated it
- Link to view the task

## Disabling Email Notifications

If you don't want to use email notifications, simply don't set the SMTP environment variables. The service will log a warning and continue without sending emails.

## Troubleshooting

### Emails not sending

1. Check that all SMTP environment variables are set correctly
2. Verify your SMTP credentials are correct
3. Check server logs for email-related errors
4. For Gmail, ensure you're using an App Password, not your regular password
5. Check firewall/network settings if using a corporate SMTP server

### Connection timeouts

- Try different ports (587 for TLS, 465 for SSL)
- Check if your server allows outbound SMTP connections
- For development, consider using Mailtrap or similar testing service

### Authentication errors

- Verify your username and password are correct
- For Gmail, ensure 2-Step Verification is enabled and you're using an App Password
- Check if your SMTP provider requires specific authentication methods

### "Sender address rejected" error (553)

**Error**: `553 5.7.1 <sender@example.com>: Sender address rejected: not owned by user`

**Cause**: The `SMTP_FROM_EMAIL` doesn't match the `SMTP_USER` email address. Most SMTP servers require the sender address to match the authenticated user's email.

**Solution**: 
1. **Recommended**: Don't set `SMTP_FROM_EMAIL` in your `.env` file - the system will automatically use `SMTP_USER` as the sender
2. **Alternative**: Set `SMTP_FROM_EMAIL` to the same email as `SMTP_USER`
3. **For Gmail**: You can use email aliases like `yourname+nanotask@gmail.com` (if your SMTP_USER is `yourname@gmail.com`)

**Example**:
```env
# ✅ Correct - SMTP_FROM_EMAIL matches SMTP_USER
SMTP_USER=info@naroxima.com
SMTP_FROM_EMAIL=info@naroxima.com

# ✅ Also correct - Omit SMTP_FROM_EMAIL (will use SMTP_USER automatically)
SMTP_USER=info@naroxima.com
# SMTP_FROM_EMAIL not set

# ❌ Wrong - Different domains will cause rejection
SMTP_USER=info@naroxima.com
SMTP_FROM_EMAIL=info@nanotask.com  # This will be rejected!
```

**Note**: The email service automatically uses `SMTP_USER` as the sender to prevent this error, even if `SMTP_FROM_EMAIL` is set differently.


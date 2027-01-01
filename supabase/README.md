# Supabase setup

1. Open the project's **SQL Editor** and run [`schema.sql`](schema.sql). It creates the profile, post, comment, post-like, comment-like, and notification tables, their Row Level Security policies, activity triggers, and the `post-illustrations` Storage bucket. Comments support replies. The script adds new fields and tables to existing projects, so rerun this updated version if you already set up the database.
2. In **Authentication → Providers**, enable Email. Choose whether new accounts must verify their email before signing in.
3. In **Project Settings → API Keys**, use the project's publishable key (or legacy `anon` key) in `supabase-config.js`. The project URL and publishable key are already set there.
4. Serve this folder through a local web server or static hosting, then open the site's URL. Do not open `index.html` as a `file://` URL.

The publishable key is meant for browser use. Never put a `service_role` or secret key in this project. Row access is enforced in Postgres with RLS; signed-in users can create posts, comments, and likes as themselves. Notifications are generated for new post likes, comments, replies, and comment likes; they appear in the bell menu and update in real time. Uploaded photos and drawings are stored as public PNGs because they appear on public posts. The browser converts PNG, JPG, and WebP photo uploads to PNG; uploads are limited to the signed-in user's folder and PNG files up to 4 MB. **Terpopuler** sorts by the combined count of post likes, comments, and likes on those comments, using newest first to break ties.


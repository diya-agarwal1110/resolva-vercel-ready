RESOLVA — VERCEL DEPLOYMENT AND FUNCTIONALITY UPDATE
====================================================

This project keeps the existing React/Vite interface and uses PostgreSQL for
persistent Vercel data. Vercel's serverless filesystem is temporary, so the
local SQLite file is not used by the deployed API.

FUNCTIONALITY IN THIS VERSION
-----------------------------
1. Text-first interface: navigation and actions use words, not decorative icons.
2. Students can register, sign in, report complaints and track their own reports.
3. New complaints are automatically assigned to the registered maintenance staff
   member with the lowest active workload. Admin does not need to assign each ticket.
4. Assigned staff can start work, upload repair evidence and mark a complaint Resolved.
5. When staff marks a complaint Resolved, a persistent in-app notification is
   created for the reporting student.
6. Student can Confirm Resolution (status becomes Closed) or choose Still Not Fixed
   (status becomes Reopened; a notification is sent to the assigned staff member).
7. Staff can only update complaints assigned to their account; students can only
   verify their own complaints.

DEPLOY TO VERCEL
----------------
1. Push the project folder (the folder containing package.json) to GitHub.
2. In Vercel, choose Add New -> Project and import that GitHub repository.
3. Framework preset: Vite. Build command: npm run build. Output directory: dist.
4. Create a PostgreSQL database using Neon or a Vercel-supported PostgreSQL provider.
5. In Vercel Project -> Settings -> Environment Variables, add:
   POSTGRES_URL = the pooled PostgreSQL connection string
   RESOLVA_ADMIN_INVITE = a long, private administrator invite code
6. Add the variables for Production (and Preview if needed), then redeploy.
7. Open https://YOUR-PROJECT.vercel.app/api/health.
   Expected response includes database: PostgreSQL.

IMPORTANT DATABASE NOTE
----------------------
The previous "Could not save changes to database" message is expected when the
Vercel PostgreSQL connection string is missing, invalid, or points to a database
that cannot be reached. Code changes cannot create a hosted database or know its
password. Configure POSTGRES_URL in Vercel and redeploy. Never put database
credentials in source code or send them in chat.

DEMO SIGN-IN
------------
Student: student@resolva.demo / Student@123
Admin:   admin@resolva.demo / Admin@123
Staff:   staff@resolva.demo / Staff@123

The demo staff account receives new assignments automatically. Additional staff
accounts can be registered from the sign-in screen; new complaints are distributed
among registered staff by active workload.

LOCAL DEVELOPMENT
-----------------
npm install
npm run dev

The local development server uses the SQLite file resolva.sqlite. The Vercel
production API uses PostgreSQL and does not write to that file.

SECURITY NOTE
-------------
This is an academic project build, not an audited institutional production system.
Change demo passwords and use a strong private admin invite code before public use.

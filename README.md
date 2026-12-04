# SchoolDesk v2

## Start (Windows)
1. Open Docker Desktop and wait until it is running.
2. Double-click `START.bat`. The app opens at http://localhost:5273
3. Sign in with `BOOTSTRAP_PRINCIPAL_USERNAME` and `BOOTSTRAP_PRINCIPAL_PASSWORD` from the `.env` file.
   The login is created automatically on the first start.

`STOP.bat` stops the app. `BACKUP.bat` saves a copy of the database in `backups/` while the app is running.

On Mac or Linux: `docker compose up --build`, then open http://localhost:5273

## Separate from the old version
v2 uses ports 5273 (app), 4100 (API) and 5433 (database) and has its own empty database.
It does not read or change the old project's data.

## Phone
On the same Wi-Fi, open `http://<computer-IP>:5273`. Allow ports 5273 and 4100 through the firewall.

## Features
- Students: search, add, edit, delete, restore, CSV import and export, printable report
- Marks: mark sheets, performance, class results with ranks and pass or fail
- Promote students to the next class
- Attendance and timetable (optional modules, switched in Settings)
- Teachers, classes, subjects
- Roles, permissions and individual exceptions

## Importing students
Students > choose a class in the filter > Import template. Fill it in Excel, save as CSV
(UTF-8), then use "Import into ...". If any row has a problem, nothing is imported.

## Before public internet use
Needs HTTPS, a production web build, strong secrets, a closed database port and automatic backups.
Do not share `.env` or backup files.

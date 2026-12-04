# Dashboard reminders (push sender)

A small Cloudflare Worker that sends the Work Dashboard's to-do reminders as notifications to the Dashboard app on iPhone and Mac.

How it fits together:

1. In the dashboard, a to-do with a reminder becomes an event on the **Dashboard Reminders** Google Calendar.
2. Every minute this Worker reads that calendar's secret iCal address and pushes any reminder that has come due.
3. The Dashboard app (Home Screen on iPhone, Dock on Mac) shows it. Tapping it opens the dashboard's To-dos on that device.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/banksie312/things-bounce/tree/main/push-worker)

When deploying you'll be asked for two secrets:

- `ICS_URL`: Google Calendar → Settings → Dashboard Reminders → Integrate calendar → Secret address in iCal format.
- `PAIR_CODE`: any code you choose. You type it once on each device when turning reminders on.

Everything else (the KV store, the push keys, the every-minute schedule) is set up for you. It runs on Cloudflare's free plan.

# Comeback Compass submission copy

Project name: Comeback Compass

Main award category: Best Niche Solution

Live link: https://comeback-compass-mput2.vercel.app

One line description:
Comeback Compass turns a training break into a personal restart plan built from your own Hevy history.

Description:
Life interrupts training. Comeback Compass is built for the moment a lifter
returns after weeks or months away and does not know what load to start with.
It connects to Hevy with read-only OAuth scopes (workouts, exercise
templates, body measurements), measures how long the break has been, looks at
the last top set of each main lift, and builds a three-week ramp: Re-entry,
Rebuild, Resume. Week one loads are scaled to the gap, from 95 percent after
a short break down to 50 percent after a long one. Body weight is shown as
context only, never as a verdict. A sample comeback is available before
connecting, so anyone can see the full result in seconds. The result can be
downloaded as a comeback card or copied as text. Sharing is always manual,
and nothing is posted or changed in the Hevy account.

Testing instructions:
1. Open https://comeback-compass-mput2.vercel.app
2. Click "See a sample comeback" to view a full result with sample data, no
   account needed.
3. Click "Connect Hevy" and allow the three read-only permissions.
4. The app reads your workout history and shows your gap, restart loads per
   lift, and the three-week ramp. Accounts with no workouts see an honest
   empty state.

Screenshots:
- docs/screenshots/01-landing.png
- docs/screenshots/02-sample-verdict.png
- docs/screenshots/03-mobile-plan.png

Built with: Node.js, Hevy OAuth and API, Vercel.

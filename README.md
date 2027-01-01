# Area53

Plan and engineer building developments: projects, floor plans turned into vector walls by AI, and wiring design.

## Run

```
npm install
npm run create-admin -- you@example.com
npm run dev
```

- Web app: http://localhost:5173
- Admin app: http://localhost:5174
- API: port 3053

`create-admin` makes an account for the admin app and prints a link to set its password (open it while `npm run dev` is running). Stop the server before running it on the embedded database. Run it again for an existing admin to get a new link.

Admins and users of the editor are separate accounts, also with the same address. To work in the editor, register there like everybody, then give that user a subscription in the admin app, under Users.

Without SMTP settings, emails (confirmation and password links) are written to the server log.

## Configuration (`server/.env`, see `server/.env.example`)

- `DATABASE_URL`: Postgres connection string. When empty, an embedded Postgres (PGlite) in `server/.pgdata` is used.
- `GEMINI_API_KEY`: key for AI wall detection. The model is chosen in the admin app.
- Logins, email and Paddle: see the example file. They are required with `NODE_ENV=production`.

## Accounts and subscriptions

- A subscription is paid once, for a month or a year, and for a number of projects. It does not renew by itself.
- A project can be edited while it has a place in an active subscription (`subscription_projects`). Otherwise it is read-only. This is worked out on every request: see `server/src/access.ts`.
- Creating a project takes a place, deleting it frees the place. Projects cannot be switched during a period.
- Adding projects costs the part of the period that is left. A renewal starts when the current period ends, and brings its own choice of projects.
- Users without projects see the sample project, which is chosen on the page of its owner in the admin app.
- Admins have tables of their own (`admins`, `admin_sessions`, ...). Both apps share the login code in `server/src/auth/`; `TABLES` in `sessions.ts` says which tables belong to which app.

## Layout

- `server/`: Fastify API. `src/routes.ts` has the projects, floors, uploads and wall detection; `src/auth/` logins and accounts; `src/billing/` subscriptions, orders and Paddle; `src/assets.ts` the texture library (of each user, and the shared one that admins fill); `src/admin/` what the admin app uses.
- `web/`: Vue 3 editor. Wiring rules, routing and cable lengths live in `src/lib/wiring.ts`; the SVG editor is `src/components/PlanCanvas.vue`. The 3D view is `src/components/SpaceView.vue` (Three.js, loaded when first opened); the shapes it draws are worked out in `src/lib/space/`, in meters and without Three.js. Colors and textures of walls are tied to a place on a side of a wall (`src/lib/walls/finishes.ts`), and the face there wears them; those of floors and ceilings are tied to a point (`src/lib/flooring.ts`). Separators do not count for finishes: those of areas only divide areas, and those of ceilings only heights. What divides finishes are cuts, made in 3D (**C**), and nothing else knows about them: `design.floorCuts` and `design.ceilingCuts` are lines like separators (`src/lib/patches.ts` joins what separators divide, and cuts that into pieces), `design.wallCuts` are such lines in the plane of one side of a wall, kept as places on it together with what they lie on: an edge, a door or window, or another cut (`src/lib/walls/patches.ts`). A piece can keep the tiles at its edge whole: `src/lib/overlap.ts` lets them go on across the cut, and the piece beside it gives way. That is what is drawn and counted (`wallsShown`, `groundsShown` and `coversShown` in the store), while finishes stay tied to the pieces as they were cut. `src/composables/useCutInSpace.ts` draws them. In a project from before there were cuts, they take the place of separators with different finishes on both sides when it is loaded (`src/lib/cuts.ts`). Columns and beams are in `src/lib/structure.ts`: a column is cut out of the walls it is in and gives the room its corners, and a wall under a beam ends at its underside. Stairs are in `src/lib/stairs.ts`: a stair belongs to the floor where it starts (`design.stairs`), with its sizes in meters, and everything else follows from that and the height of the floor: its steps, the opening in the slab above (over all steps with too little headroom), and what the next floor shows. The store works out both sides for every floor (`stairways`), and leaves the openings out of areas, floors, slabs and ceilings. `src/lib/space/stairs.ts` makes the pieces that both the 3D view and the picture in the sidebar (`StairPicture.vue`) draw. Lowered ceilings are in `src/lib/ceilings.ts`: walls and ceiling separators (not those of rooms) divide the ceiling of a floor into parts, each with its own level tied to a point in it, and the wall faces of a room end at the ceiling. Their finishes (`design.ceilingLooks`) go on over parts at the same level, and are laid as floors are, but as seen from below; the step between two levels wears what the lower one does, unless it has a finish of its own, tied to the point in its middle (`src/lib/ceilingSides.ts`). Lights and fans are measured from the lowered ceiling; cables and junction boxes stay above it, and `src/lib/hatches.ts` puts an access door below each box there, which wears the finish of the ceiling unless it has a color (kept with its boxes). A part is lowered to its top, and has a thickness of its own below that. The height of a floor stays the one to the slab. An area with a point of `design.shafts` in it is a shaft, for ventilation and plumbing: finishes in it are kept, but not shown or counted. Windows have a type (W1, W2, ...), kept in the settings of the project (`settings.windows`): its layout of sections, frame, colors, glass and size. `src/lib/windows.ts` works out the shape of a window from that, for the preview in the sidebar (`WindowPicture.vue`), the plan and 3D alike. Each window also keeps the width, height and arch of its type, so that walls and surfaces do not have to know about types; the store keeps the two the same, and undo brings back types together with the design. Doors work the same way (D1, D2, ... in `settings.doors`; `src/lib/doors.ts`, `DoorPicture.vue`): a type is described as seen from the side that the door opens to, and each door keeps for itself which side that is and where it is hinged. What the two have in common is in `src/lib/openingTypes.ts`. In 3D, doors and windows can be selected, placed, moved and resized: `src/lib/space/openings.ts` finds them and works out where they go, `src/composables/useOpeningInSpace.ts` keeps a draft while the pointer is down, and `src/lib/space/leaves.ts` says how the leaves of a door move when it is shown open (which is not saved). The view turns around the point that is pointed at (`src/lib/view.ts`, which also draws the cube in the corner); only touch still leaves that to the OrbitControls of Three.js. Which walls make way with "Hide in front" is worked out in `src/lib/space/cutaway.ts`. Walking inside (**G** in 3D) takes the same shapes as what one bumps into: `src/lib/space/walk.ts` knows where one can stand, which way to look at the start, and which doors open; the view itself only moves the camera. With stairs, it also knows the floors above and below: each edge blocks between two heights, and one stands on the highest step or floor within reach. Arched tops are in `src/lib/arch.ts`. Furniture is in `src/lib/furniture/`: a category (sofa, armchair, coffee table, TV unit, TV, dining table, chair, floor lamp, fireplace, robot station) has models, and a model lists the values that can be set for it (`fields`, from which the sidebar is made) and makes its parts from those, in meters. The parts are all there is: 3D, the pictures and the symbol on the plan are drawn from the same ones, and each says how it shows on the plan. Only two things are not parts: what goes on up to the ceiling (`rise`), which depends on the room, and what only the plan shows, such as space to keep free (`marks`). What was set is a type of the project (SF1, TV1, ... in `settings.furniture`), and `design.furniture` only says where there is one of it; what has a back is placed by the middle of that, so that it stays at its wall when its type gets deeper, and goes along when the wall moves (`carryBacked` in `src/lib/walls/mounts.ts`). Each model is a folder in `models/` that uses nothing but `kit/` and its own files, and the rest of the app asks a model what it is like, never which one it is (`isolation.test.ts` checks both), so that models can be brought in from outside later. To add one, write its folder and put it in the list of its category in `index.ts`; a new category also needs its name in `types.ts` and a tool. A count can be automatic (`auto`): seats of a sofa are as many as fit, until their number is set. How many tiles that takes, with the joints between them and rows that are shifted (`src/lib/patterns.ts`), is worked out in `src/lib/tiles.ts`.
- `admin/`: Vue 3 admin app: users, subscriptions, orders, prices, shared textures. It shares styles and helpers with `web/`.

## Test

```
npm test
npm run typecheck
```

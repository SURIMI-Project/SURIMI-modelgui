# Simulation creation

- `CreateSimulationModal.tsx`: shared dark modal shell; blocks closing during submission.
- `cases/`: one entry component per case, passing its backend identifier and display label to `ScenarioCreateSimulationModal.tsx`.
- `ScenarioCreateSimulationModal.tsx` owns options loading and the create mutation, scoped to the selected case.
- `flows/ScenarioSimulationFlow.tsx` owns shared navigation, validation and submission. Payloads and saved-configuration queries use `options.scenario_name`.
- `flows/northwestern/` currently houses the reusable HCR, duration, climate and review sections and styles; the previous Northwestern flow entry re-exports the shared flow.
- React Hook Form owns the draft; Zod validates against the options used to open it.
- Services and server-state hooks own HTTP requests and cache updates.
- `scenarioWorldConfig.creationEnabled` controls setup availability on details and runs pages.
- Setup availability is controlled per case in `scenarioWorldConfig`; backend scenario availability still controls access.
- Show and allow new rules only for entries with `hcr_eligible: true`. Every case starts on the HCR step. When no eligible entries exist, replace the selector with an explanatory message, omit the editor and offer Continue Without Harvest Control Rules; Next stays disabled with an explanatory hover/focus tooltip. Always retain the climate step; if the backend supplies no choices, show an explanatory message and allow Next without a selection.
- Live local options checked on 2026-11-18: Northwestern has 6 eligible HCR entries and 3 RCP choices; Aegean has no eligible HCR entries and no climate choices; Anchovy Bay has no eligible HCR entries but has 3 RCP choices. Both newly enabled cases have 2013–2050 date limits. Aegean and Anchovy therefore retain an explanatory HCR first step without editable rules. No experiment was submitted during this verification.
- Aegean remains based on the current species contract. Functional-group-targeted HCR creation is not implemented or inferred.

## Northwestern inputs

- Simulation name: collected beneath the species table in a plain, constrained-width React Aria field with a character counter. No separate naming step or extra card. The flow is HCR, duration, climate, then review. Create simulation is available on review once the required 1–24 character name and other inputs are valid.
- Simulation horizon: 5, 10, 25 and 50 years in a two-column grid, with descriptions and calculated end dates. Calendar-year addition uses the model start from `experiment-options` and clamps leap-day anniversaries to February’s end. Choices beyond the API maximum remain visible and disabled; a hover/focus tooltip explains the contract limit and latest supported end date. Submission uses the selected end date; there is no one-year override. Climate selection remains a separate step for every duration.
- Run type: single simulation only for now; submission always sends `is_mse_run: false`.
- Climate: a separate climate step includes shared `IpccScenarioCard` radios with descriptive content from `mock-data/content/climateScenarios.ts`. Only choices returned by `experiment-options` appear; original backend identifiers are submitted unchanged. The climate step remains visible if no choices exist, explains that backend-supported options are needed, and allows continuing without a selection.
- RCP and SSP identifiers have separate descriptions. SSP headings, categories, descriptions and warming ranges reproduce the PM-approved screenshot verbatim. Its long-horizon wording is presentation copy; it does not override backend climate requirements for shorter runs. Unknown identifiers retain the backend label with neutral copy; no inferred pathway mapping or duration-based climate default is applied.
- HCR opens first with no species selected and no graph. The empty editor card offers Continue Without Harvest Control Rules; the footer contains only Next. Next is disabled when no species are selected, with a hover/focus tooltip explaining that the user must select species or explicitly choose Continue Without Harvest Control Rules. This also applies to an empty saved configuration. Previous preserves the selection.
- Existing saved configurations remain available through the Rule source selector when present.
- Manual rule: eligible species/life stage from scenario options, biomass limit/base displayed and edited in tonnes, positive fishing mortality per year.
- Form state and API payloads retain kg (`biomass_limit_kg`, `biomass_base_kg`) and `f_max`. Inputs and graph drag coordinates convert at the display boundary.
- Defaults come from `experiment-options` when supplied, otherwise from the protected `initial-hcr-data` endpoint. Match species and life stage; exclude length/age-specific entries. Initial biomass and mortality are references, never inferred rule thresholds.
- The form starts with an empty rule list. Selecting a species adds its controller defaults to the draft, even when the user does not change any values. Only selected species/life stages are sent in `harvest_control_rules`; clearing the selection sends an empty list. This controls the HCR payload, not the ecosystem model's species membership.
- The main searchable Species chooser lists eligible entries that are not already selected, with name, code and life stage. It is labelled Select a species with smaller Search by name or code guidance. The chooser receives focus only when setup first opens. Returning to HCR focuses the step heading so the dropdown stays closed. Its menu matches the full input control width and closes after mouse or keyboard selection; the search clears after adding a species. After selection, focus moves to the selected species row and scrolls it into view; saved-rule selections focus the species editor heading. Removed species return to the chooser. Choosing a row in Selected species changes the active editor without changing the payload.
- Selected species includes unchanged and adjusted rules, a count, individual removal actions and Clear all. The list scrolls without a second search field, with a thin scrollbar styled to match the panel. The scrollbar sits outside the card alignment, with space below the list before the sidebar note.
- Each selected row has a truncated name and code/life stage. The list scrolls independently. Removing a row excludes its rule; restoring defaults in the editor keeps the species selected. Incomplete defaults remain selected and require valid user input before advancing.
- The active species has one graph and three keyboard inputs. Typed decimal text is preserved, while form/API state retains numeric kg and mortality values. Only active-species fields are displayed.
- The species column uses one rounded glass card with uniform padding. Selection uses background highlighting. Text labels preserve accessible names and ellipsis through the shared Text component; dropdown text alone uses React Aria label/description slots.
- Step one is titled Harvest control input. The explanation and TAC formula sit above the editor. Species identity, initial references and value status share the editor header. Initial biomass and mortality use semibold text. Default values appear as plain text with a subtle shadow; changed values expose a Restore defaults action with a reset icon. The chart fills remaining space above the inputs, with bounded internal scrolling on smaller screens.
- Curve dragging and keyboard editing share form state. Returning values to defaults retains the species in the selection and payload, ignoring kg/tonne floating-point conversion noise.
- The final summary lists every selected species, including those using defaults. The review uses a layout up to 64rem wide without an outer card. The summary sits directly above the bordered species table, with aligned content edges and a simple gap between sections. The compact case/duration/climate header and table column headings stay fixed; only the species list scrolls for longer selections. Adjusted species appear first, retaining selection order within each group. Species are shown in a compact table with fixed columns for biomass limit, biomass base and fishing mortality. Units appear once in the sticky column headings. Adjusted species use tinted rows and rose numbers; unchanged fields use dashes. The table scrolls horizontally within its region on narrow screens. Unchanged species use compact name/code rows with a Default values status; only individually changed fields show numeric values in rose, without baseline comparisons or unchanged fields. The header shows case study, duration and climate in one row (stacked on narrow screens), without model dates, and the species count appears once in the Species column heading. Case, duration, climate, species and rule status use icons. All selected species remain included in the payload. When no species are selected, the review replaces the count/icon row with a larger No species are selected heading and a separate explanation that the simulation runs without HCRs. The name field sits centered below the table. The title, summary, table and name field use consistent 32px section gaps. The name remains visible while longer species lists scroll, with extra space above and below it for an empty selection. Previous returns to climate, and Create simulation submits from review.
- Options and fallback defaults must load successfully before the form opens. A failed required request replaces the form with an explicit error state and Close / Try again actions; species controls, charts and Next are hidden. HTTP 5xx responses show Server error with the actual status (controller_unavailable currently maps to 502); network failures have a separate connection message. Retry refetches failed requests and opens the form only after recovery, including when a failed query retains cached data.
- Protocol input bounds: `0 < biomass_limit_kg <= 3,300,000,000,000` and `0 < biomass_base_kg <= 3,300,000,000,000` and `0 < f_max <= 100`. Biomass is treated as kg at the API boundary and displayed as tonnes.
- Limit and base are independent. Base at or below the limit renders an all-or-nothing switch at the limit; both control values remain editable. The editor explains this behaviour without changing the TAC callout design.
- Visual ranges fit the active rule’s values, remain stable while dragging or reducing values, and expand when larger valid values are entered.
- Hover along any red-line segment to see the annual TAC formula and result in tonnes/year. The callout is offset with a pointer and hidden during dragging.
- Saved configuration summaries come from `experiment-options`; hide the saved mode when the list is empty.
- Full saved rules are fetched only after configuration selection. The species dropdown selects a read-only graph and values; Edit a copy enables changes.
- Edit a copy loads saved thresholds into the draft and submits inline rules; it never changes the saved configuration.
- Copied rules absent from the current eligible entries remain visible but block submission; choose another configuration or start a new one.
- No automatic SSP/RCP mapping or fabricated species. Climate choices remain exactly those returned by `experiment-options`; thresholds come from backend-provided defaults and user changes.

## Step transitions

- Forward/back navigation uses a short directional slide and fade with the existing Framer Motion dependency.
- Form components stay mounted where needed to retain HCR selection, reset baselines and draft values. Footer actions stay fixed.
- Navigation is locked while transitioning; focus moves to the new heading after the transition, or to the species chooser only on the initial HCR visit when available. Reduced-motion preferences disable the movement.

## Submission

- Previous preserves the draft. Closing and reopening starts a new draft.
- Continue Without Harvest Control Rules uses the shared Button in the empty editor card. There is no separate skip action beside Next.
- Forward actions validate the current step live and remain disabled until complete. Shared React Aria tooltips explain missing requirements on hover and keyboard focus; disabled native buttons use a focusable wrapper. The final name field is marked required and does not show ordinary client-validation errors.
- Server failures retain inputs and remain visible; submitting disables edits and closing.
- Success invalidates experiment lists and notifies the opener.
- The service revalidates case capabilities before sending the payload.
- Saving or managing HCR configurations is outside this flow.

## Backend compatibility

- `hcr_eligible` filtering is enforced in the UI, controller defaults, experiment payload validation and configuration-save mutations.
- Saved rules must still be eligible and belong to the current eligible scenario entries. Invalid copied rules are preserved for inspection and block submission.
- Biomass limit/base ordering remains independent; restoring eligibility filtering does not revert support for the all-or-nothing rule.

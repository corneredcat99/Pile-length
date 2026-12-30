# Pile Length

Open the app: https://corneredcat99.github.io/Pile-length/

To use it offline, download `dist/PileLength.html` and open it in Edge or Chrome. The app sends nothing out.

## Use
1. **Project:** check the design parameter set, model factors, target UR and stress classes. *Show partial factor table* opens the NA to SS EN 1997-1:2010 factors to look up; it is reference only.
2. **Boreholes:** read them from log PDFs (below), type them, paste from Excel, or use *Import workbook* (BP Design Rev31 layout; macros are never run).
3. **Pile types:** enter IDs, COL, FEL and tension loads.
4. **Results:** select a cell to see the checks behind it, then export CSV or print.
5. **Length check:** check many piles of a given length and load against the same ground (below).
6. **Pile groups:** check each group for block failure (below).

Use **Save** to keep a project file. The browser also keeps a backup of the last project on that PC, but do not rely on it.

## Log reader
1. Open **Log reader** and choose one or more PDFs. Pages with usable text are read directly; scanned pages use OCR.
2. For each borehole, compare the values with the page. *Show* marks where a value came from.
3. Tick off every point listed, then confirm. Only confirmed boreholes enter the project.
   - The grade list for each layer comes from the active design parameter set, so grades added or renamed on the Project screen can be chosen here. Grades without design parameters are listed separately.
   - **Reset to log reading** puts one borehole back to the values first read from its log. **Reset all boreholes** does this for every changed borehole and returns *N between tests* to its default. Both ask first. Boreholes already in the project stay as they are until confirmed again.
4. To confirm many at once, choose **Batch confirm**. It lists every borehole with its levels, water depth, layers and grades. Recorded water levels can be accepted together; core loss, mismatches, scans and water at ground level must still be settled one by one. Confirmed boreholes are used by the results, sandwiched layers and plan at once. A borehole already in the project is replaced only after you agree, and keeps its COL, assumed ground and sandwiched layer choices.

- Reads the GIE boring log and the "Log of boring" form used by Betime and RyobiG. Other pages are listed as not read.
- Scanned pages (OCR) work for the GIE form only. Betime PDFs must contain text. RyobiG PDFs may draw their lettering as pen strokes; these are matched exactly against known letter shapes, and an unknown shape is reported, never guessed.
- Betime and RyobiG:
  - Base depth is worked out from ground level and the printed reduced level, then checked against the depth scale.
  - `12/300` is N = 12. `100/135` is 100 blows for 135 mm. `Rebound` is 100 blows with no penetration.
  - The highest daily water reading is filled in. All readings are listed for you to choose from.
  - Old Alluvium grades O(A) to O(E) and F1 are kept as logged. Set 1 has design parameters for O(A), O(B), O(C), O(D) and O(E) with N below 50, and F1 with N up to 30, all with shaft friction only (base method None). O(A) counts as competent rock. O(D) or O(E) with N of 50 or more, and F1 with N above 30, have no design parameters yet, so boreholes with those layers give no length. Sets 2 and 3 have none of these.
  - S(II) has design parameters in Set 1 only: competent rock, 600 kPa shaft friction and 7500 kPa end bearing. S(I) is left out on purpose: intact rock at great depth, rarely met in projects.
- An SPT value applies from its test depth down to the next test, as in the workbook. You can switch to the lower of the tests above and below.
- A test starting within 150 mm above a boundary is given to the layer below, because the first 150 mm is seating.
- Fill with no test gets N = 0. Rock S(III) or better with no test gets R. Set NSF layers yourself.
- OCR can misread. Always compare scanned logs value by value.

## Pile IDs
`<type><diameter mm>[class letter][T][G<number>][-S]`, for example `BP1800AG1-S` or `DP600T`.

| Type | Pile |
|---|---|
| BP | Bored pile |
| DP | Driven pile |
| MP | Micropile |
| TP | Temporary pile |
| SBP | Secant bored pile wall |
| CBP | Contiguous bored pile wall |

Driven piles (DP) have their own resistance factors on the Project page. Every type uses the same design parameter set, model factors, shaft-only factor and stress classes, and all types other than DP share the bored pile resistance factors. Types other than BP carry a remark asking you to confirm that these suit the pile. SBP and CBP are calculated as a single pile with friction on its full perimeter, using the load per pile.

## Resistance factors
On the Project page, **DA1-2 resistance factors** fills in the NA to SS EN 1997-1:2010 values for bored and driven piles, with or without explicit verification of SLS. Any value can be typed over; the choice then reads *Own values*. The factors used are listed in reports.

A project saved before driven piles had their own factors keeps its DP piles on the bored pile factors, so its lengths do not change. The Project page then offers **Use driven pile factors**.

## Design parameter sets
**Project > Design parameter sets** holds fs, qb and rock settings by grade. **Save this set** writes the active set to its own file (`.params.json`). **Load a set** brings it into another project: it lists what will be added, changed or removed, and waits for your OK. A set with the same name is replaced; other sets, boreholes and piles stay. Loading also accepts a whole project file and takes only its sets. **Delete** beside a set's name removes it from this project after you confirm. If it was the active set, the first remaining set becomes active and lengths change with it. The last set cannot be deleted, and saved `.params.json` files are not affected.

## Base value in rock
A rock grade gives its own base value only when the toe is at least 1.0 x diameter into it (the minimum socket setting). With less, the lowest base value within that length above the toe is used, for example 6000 kPa from S(III) for a toe that has just entered S(II). The results say when this applies. Rock entered straight from soil still needs its full socket.

## Socket lengths
Results list the socket length in each type of competent ground separately, below COL (or FEL where one applies): **SPT N ≥ 100**, then S(IV), S(III), S(II) and any other rock grade. The CSV files and printed reports have one column for each type met.
- *SPT N ≥ 100* is soil logged with 100 blows or more, such as `100/50`, or R. It leaves out fill, NSF layers, N capped in S(VI), and sandwiched layers given weaker values.
- S(IV) is listed by its grade when the design parameter set marks it as competent rock, or when it has 100 blows or more, or R.
- The lengths are totals, so a grade met twice is added up. They are for information: the *Rock socket check* still uses the continuous length of competent rock above the toe.

## Negative skin friction (NSF)
Tick the NSF layers on each borehole, then choose the method under **Project > Negative skin friction (NSF)**. The methods follow `_reusable files\Negative Skin Friction.pdf`.
- **Beta method** (default): fs = Beta x sv', with sv' the average effective vertical stress in the layer. Beta is set by soil in the table. The only defaults are those in the reference: Fill 0.35, F1 0.35, F2 0.25 and M (Marine Clay) 0.22.
- **Other soils** have no default. Add them with your own value: **Add soil**, or **Add to table** when an NSF layer needs one. Until then, piles in that borehole show an input error instead of a length.
- **Minimum fs**, 20 kPa, applies to the Beta method only. It comes from the original workbook, not the reference. Set it to 0 for Beta x sv' alone.
- **Alpha method**: fs = Alpha x cu, with Alpha 1.0. Give cu by soil in the table. Use the final cu after consolidation, not the value straight from the site investigation. There are no default cu values.
- Projects saved with one Beta for all soils keep it for the soils that have NSF layers, so their lengths do not change on opening. **Use reference values** switches them to Beta by soil.
- An NSF layer still needs a row for its grade in the design parameter set. M and F2 have none by default.

## Water level
Where a log has several water readings, the highest level is used and recommended. You can choose another reading, or type one; the results then list the difference. All readings stay with the borehole. Water level only affects NSF by the Beta method in this app, and a higher level gives a lower NSF, so check a lower level too where there are NSF layers.

## Ground above the log
Where the site is now higher than the ground level in a log, enter **Actual ground RL, if higher** on the Boreholes page. The **Use RL ... for all boreholes** button copies it to the rest; boreholes logged at or above that level are not affected.

- The added ground takes the grade and NSF tick of the top layer, and the lowest N of that layer (neighbouring intervals of one grade).
- A COL above the log is then allowed. Shaft friction or NSF in the added ground counts from COL down. It never counts as rock or as a socket.
- Its weight is added to the stress used for NSF, also when COL is below the logged ground level. Water stays at its recorded reduced level.
- It is marked in the results, report, CSV and BH Plan section.

## Sandwiched layers
**Sandwiched layers** on the Boreholes page, below the layer table, lists every better layer with weaker soil above and below it. The list updates as the log is edited, and the borehole list shows how many are still to decide. For each one, choose *Keep as logged* or *Use the surrounding soil*, and compare the pile lengths.

- Surrounding soil: the layer takes the grade and N of the logged intervals next to it. The lower fs and the lower qb are used separately, and rock no longer counts as rock.
- Neighbouring intervals under one row of the design parameter set count as one layer, compared by average fs and qb.
- Weak lenses, NSF layers, and layers at the top or bottom of the log are not listed.
- Undecided layers are calculated as logged and marked in the results, report and CSV.
- Changing the logged values of a layer or its neighbours makes it undecided again.

## Length check
Checks given pile lengths and loads. It uses the project's boreholes, sandwiched layer choices, design parameter set, factors and target UR, and the cases are saved in the project file.

- Each row is one pile: borehole, pile ID or diameter in mm, length or toe RL, and loads. Paste a block from Excel into any cell; a heading row is skipped.
- Blank loads come from the stress class in the pile ID. With only a working load, DA1-1 and DA1-2 are 1.4 and 1.12 x that load, rounded down to 50 kN as in the design. Blank COL comes from the borehole.
- **Pass:** every UR is within its target. **Above target UR:** no UR exceeds 1.0, but one is over its target. **Fail:** a UR exceeds 1.0, or the rock socket, rock penetration or founding grade is not met.
- *Shortest that works* is the length the design search gives for the same pile, for comparison. The given length itself is checked exactly, not rounded to the search step.
- **Add designed piles** lists every borehole and pile type in use at its designed length, as a starting point.
- It uses the same calculation as Results, so it checks loads and lengths, not the method.

## Pile groups
Checks each group two ways, as SS EN 1997-1 cl. 7.6.2.1 asks: the piles acting individually, and the piles with the soil between them acting as one block. The lower resistance is used.

- Quickest: make the group from piles selected on **BH Plan**. If a pile is later moved, removed or given another ID there, the group says so and **Update from plan** corrects it. A pile can be in one such group only. **Copy group** makes a separate trial that is not linked to the plan.
- Or, for each group, choose the borehole and list the piles with their IDs and positions in metres. Paste them from Excel, or use **Fill in a regular grid**. Easting and northing can be used directly.
- Blank lengths are the designed lengths at that borehole. Blank loads are those of the piles added together; a column load can be entered instead.
- **Block size:** the smallest rectangle B x L around the outer pile faces, at any angle. Where the piles do not fill its corners, such as a triangular group, a tight outline around them is used. B and L can also be typed. A pile more than 10 diameters from the rest is refused as a likely wrong position.
- **Block resistance:** Qs = 2 D (B + L) x fs of each layer, Qb = B x L x qb at toe level. Values come from the design parameter set, with the same model factors, resistance factors, target UR and rock base rule as the piles. D runs from the lowest COL to the highest toe.
- **NSF:** acts on the block sides only, with the same unit values and mobilisation factor as the piles.
- A pile's shaft factor reduces that pile only, not the block. FEL applies to both.
- The group passes only if the block, the piles together and every single pile pass. The shaft-only check is made for single piles, not for the block.
- Not checked: weaker soil below the toe, group settlement, and tension on the group.

## Core loss
A "core loss" or "no recovery" note on a log becomes its own interval, with no grade or N. The borehole cannot be confirmed until you choose how to treat it:
- **No friction or bearing**: the interval stays as `CORE LOSS` and adds nothing.
- **As the layer above**, **as the layer below**, or your own grade and N.

The base of the interval is worked out from the base and thickness printed for the layer below, and only used when the printed reduced level agrees. Otherwise the note is raised for you to enter by hand. The treatment used is listed in the results and exports. `CORE LOSS` can also be typed as a grade on the Boreholes screen.

## BH Plan
- Tick the boreholes to show, or use **Show all**. The same list is in the **Log reader**, where **Visualize** draws the ticked boreholes here. A hidden borehole is left out of the plan and the section only; the design still uses it, and it returns to its place in the section when shown again. The choice is saved with the project.
- **Piles on the plan:** paste pile numbers, eastings and northings from Excel into the pile list beside the plan. With a heading row the columns can be in any order. A pile ID or a diameter in mm is optional and draws the pile at its true size; otherwise it is a dot.
  - Piles are drawn in orange with their names. Names that would overlap are left out until you zoom in; pointing at a pile shows its name and position.
  - The app reports missing coordinates, repeated names, overlapping piles, and piles far from the boreholes. Swapped columns and coordinates in millimetres are recognised and can be corrected with one button.
  - **Make a pile group:** click piles to select them, or turn on **Box select** (or hold Shift) and drag. Then choose **Make group**, or add them to an existing group. The nearest borehole is suggested; another can be chosen. Groups are outlined in green on the plan.
  - The list is saved with the project. It does not change any result until its piles are made into a group.
- Select boreholes on the plan in the order they should appear in the section.
- The section shows each log at its reduced level, with water level and a small graph of the SPT N used for each layer (0 to 100). A triangle marks N of 100 or more, part penetration, or R. The dark column on the left is the pile from COL to toe for the chosen pile type; a dashed outline is in assumed ground below the log.
- On the plan, scroll the mouse wheel to zoom and drag to move. **Zoom to fit** shows all boreholes again. **Save plan** saves the view on screen.
- Distances are straight lines between boreholes. Spacing is to scale unless coordinates are missing, coincide, or are too uneven to fit; the screen says when equal spacing is used.
- Ground between boreholes is never drawn. The section does not interpolate layers.
- **Save plan** and **Save section** give SVG drawings for reports.

## Limits
- Structural capacity is not checked.
- Group effect on shaft friction is only the shaft factor the engineer enters. Block failure is checked on the Pile groups page.
- Lengths marked "Assumed ground" go below borehole termination.
- With stress values hidden, the project file still contains them. Share the report instead.

## Planned
Shaft friction reduced for group effect, from the pile positions on the Pile groups page.

## Development
- Edit files in `src`, then run `build.ps1`. It writes `dist/PileLength.html` and the same file as `index.html` for the web link.
- Tests: run `tests/make-reference.ps1` once, then `tests/serve.ps1`, and open `http://localhost:8317/tests/test.html`.
- The `tests` folder holds data from real projects, so it is kept on the designer's PC and is not in the repository. Do not share it.
- OCR accuracy: `tests/reader.html?part=1&of=1&every=6&dpi=200&deg=0.5&rough=30` compares OCR of simulated scans with the PDF text. Results appear in the page title.
- `vendor/packages` holds pdf.js 6.5.438, Tesseract.js 7.0.0, tesseract.js-core 7.0.0 (Apache-2.0) and the English OCR data. `build.ps1` embeds only the parts used.

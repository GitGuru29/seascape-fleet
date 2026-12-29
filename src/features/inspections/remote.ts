import { remoteEvidence } from "../evidence/api.ts";
import { z } from "zod";
import { colomboDay } from "../../lib/dates.ts";
import { record, driver, revision, receipt, line, type Inspections, type Role } from "./model.ts";
type Request = (path: string, body?: unknown, method?: string) => Promise<unknown>;
const summary =
  "id,vehicleId:vehicle_id,registration:vehicle_registration_snapshot,site:site_name_snapshot,date:inspection_date,supervisor:supervisor_name_snapshot,reference,submittedAt:submitted_at,state";
const fields = [
  summary,
  "siteId:site_id,driverId:driver_id,driver:driver_name_snapshot,mileageKm:mileage_km,shift,meterHours:meter_hours,fuelLevel:fuel_level,technicianName:technician_name,additionalRemarks:additional_remarks,attested,version:draft_version,updatedAt:updated_at",
  "template:checklist_templates(code,title,version,answerStyle:answer_style,meterType:meter_type,items:checklist_items(id,code:item_code,section,label:label_en,labelSi:label_si,required,allowNa:allow_na,photoRequired:photo_required_on_defect,invertPolarity:invert_polarity,reviewNote:review_note,position:sort_order))",
  "answers:inspection_responses(itemId:item_id,answer,remarks)",
  "defects(id,itemId:item_id,state,events:defect_events(state:new_state,actor:actor_id,note,at:created_at))",
  "corrections:inspection_corrections(id,actor:actor_id,reason,correction,at:created_at)",
].join(",");
const fleetRow = z.object({
  id: z.uuid(),
  registration: z.string().nullable(),
  fleet_code: z.string().nullable().optional(),
  serial_no: z.string().nullable().optional(),
  site: z.object({ name: z.string() }),
  records: z.array(
    z.object({
      id: z.uuid(),
      state: z.enum(["submitted", "draft"]),
      answers: z.array(z.object({ item_id: z.uuid() })),
    }),
  ),
});
const range = (page: number) => "&limit=26&offset=" + page * 25;
export function remoteInspections(request: Request, role: Role): Inspections {
  const read = (query: string) => request("/rest/v1/" + query);
  const write = (action: string, body: unknown, method = "POST") =>
    request("/functions/v1/" + action, body, method);
  return {
    demo: false,
    evidence: remoteEvidence(request),
    role,
    async today(page) {
      const rows = fleetRow
        .array()
        .parse(
          await read(
            "vehicles?select=id,registration,fleet_code,serial_no,site:sites(name),records:inspections(id,state,answers:inspection_responses(item_id))&asset_type=in.(tipper,prime_mover,truck,forklift,loader)&order=registration,id&records.inspection_date=eq." +
              colomboDay(new Date()) +
              "&records.order=state.desc,updated_at.desc,id&records.limit=1" +
              range(page),
          ),
        );
      return rows.map((x) => {
        const current = x.records[0];
        return {
          id: x.id,
          registration: x.registration ?? x.serial_no ?? x.fleet_code ?? "Vehicle",
          site: x.site.name,
          ...(current ? { inspectionId: current.id } : {}),
          answered: current?.answers.length ?? 0,
          status: current
            ? current.state === "draft"
              ? "In progress"
              : "Submitted"
            : "Not started",
        };
      });
    },
    async history({ date, vehicle, page }) {
      const params = new URLSearchParams();
      if (date) params.set("inspection_date", "eq." + z.iso.date().parse(date));
      if (vehicle.trim())
        params.set("vehicle_registration_snapshot", "eq." + vehicle.trim().toUpperCase());
      return line
        .array()
        .parse(
          await read(
            "inspections?select=" +
              summary +
              "&state=eq.submitted&order=inspection_date.desc,submitted_at.desc,id" +
              range(page) +
              "&" +
              params,
          ),
        );
    },
    async detail(id) {
      const result = await read(
        "inspections?select=" +
          fields +
          "&id=eq." +
          z.uuid().parse(id) +
          "&limit=1&corrections.order=created_at.desc,id&corrections.limit=100&defects.events.order=created_at,id",
      );
      const item = record.array().parse(result)[0];
      if (!item) throw new Error("This inspection is unavailable for this account.");
      item.template.items.sort((a, b) => a.position - b.position);
      return item;
    },
    async drivers(siteId, page) {
      return driver
        .array()
        .parse(
          await read(
            "drivers?select=id,name:display_name&active=eq.true&site_id=eq." +
              z.uuid().parse(siteId) +
              "&order=display_name,id&limit=100&offset=" +
              page * 100,
          ),
        );
    },
    async create(vehicleId, clientDraftId) {
      return z
        .object({ id: z.uuid() })
        .parse(await write("inspection-draft", { action: "create", vehicleId, clientDraftId })).id;
    },
    async save(body) {
      return revision.parse(await write("inspection-draft", body, "PATCH"));
    },
    async submit(draftId, expectedVersion) {
      return receipt.parse(await write("submit-inspection", { draftId, expectedVersion }));
    },
    async correct(body) {
      z.object({ correctionId: z.uuid() }).parse(await write("correction", body));
    },
    async review(body) {
      z.object({ eventId: z.string() }).parse(await write("defect-update", body));
    },
  };
}

"use client";

import { useRef, useState } from "react";
import { addPendingChange, openOfflineDatabase } from "@/lib/offline/database";
import { createOutboxItem, validateOutboxValues } from "@/lib/offline/outbox";
import { isOfflineEnabled } from "@/lib/offline/status";
import { EXIT_STATUSES, HOSPITALS, PROGRAMS, STATUSES, WARDS } from "@/lib/beneficiaries";
import { FIELD_LIMITS, todayInIndia, type BeneficiaryFormField, type FieldErrors } from "@/lib/validation/beneficiary";

const INPUT_CLASS = "mt-2 min-h-11 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm";
type FormField = { name: BeneficiaryFormField; label: string; required?: boolean; options?: readonly string[]; type?: "date" | "tel"; multiline?: boolean };
const FORM_FIELDS: readonly FormField[] = [
  { name: "name_of_child", label: "Child’s name", required: true },
  { name: "gender", label: "Gender" },
  { name: "date_of_birth", label: "Date of birth", type: "date", required: true },
  { name: "program", label: "Program", options: PROGRAMS, required: true },
  { name: "primary_diagnosis", label: "Primary diagnosis" },
  { name: "sub_diagnosis", label: "Sub-diagnosis" },
  { name: "level_of_care", label: "Level of care" },
  { name: "location", label: "Location" },
  { name: "address", label: "Address", multiline: true },
  { name: "primary_mobile_no", label: "Primary phone", type: "tel" },
  { name: "secondary_mobile_no", label: "Secondary phone", type: "tel" },
  { name: "hospital", label: "Hospital", options: HOSPITALS },
  { name: "ward_department", label: "Ward / department", options: WARDS },
  { name: "status", label: "Status", options: STATUSES, required: true },
  { name: "exit_date", label: "Exit date", type: "date" },
  { name: "family_occupation", label: "Family occupation" },
  { name: "family_members", label: "Family members" },
  { name: "interested_in_daycare_program", label: "Interested in daycare program" },
  { name: "notes", label: "Notes", multiline: true },
];

export function OfflineBeneficiaryForm() {
  const form = useRef<HTMLFormElement>(null);
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("Active");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const enabled = isOfflineEnabled();

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!enabled || busy.current) return;
    const element = event.currentTarget;
    const values = Object.fromEntries(new FormData(element));
    const { errors: validationErrors } = validateOutboxValues(values);
    setErrors(validationErrors);
    setError("");
    setSaved(false);
    if (Object.keys(validationErrors).length) {
      setError("Check the highlighted fields.");
      return;
    }
    busy.current = true;
    setPending(true);
    let db: IDBDatabase | undefined;
    try {
      db = await openOfflineDatabase();
      await addPendingChange(db, createOutboxItem(values, () => crypto.randomUUID()));
      element.reset();
      setStatus("Active");
      setSaved(true);
      window.dispatchEvent(new Event("hfh-outbox-changed"));
    } catch {
      setError("Could not save on this device. Your form values have been kept; try again.");
    } finally {
      db?.close();
      busy.current = false;
      setPending(false);
    }
  }

  if (!enabled) return null;
  return (
    <form ref={form} onSubmit={submit} noValidate className="space-y-4 rounded-lg border border-border p-4">
      <h2 className="text-lg font-semibold">Add a child (offline)</h2>
      <p className="text-sm text-muted-foreground">Dummy data only. Fields marked * are required.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {FORM_FIELDS.filter(field => field.name !== "exit_date" || EXIT_STATUSES.includes(status)).map(({ name, label, required, options, type, multiline }) => {
          const id = `offline-${name}`;
          const common = { id, name, required, disabled: pending, "aria-invalid": !!errors[name], "aria-describedby": errors[name] ? `${id}-error` : undefined, className: INPUT_CLASS };
          const maxLength = name in FIELD_LIMITS ? FIELD_LIMITS[name as keyof typeof FIELD_LIMITS] : undefined;
          return <div key={name}>
            <label htmlFor={id} className="font-medium">{label}{required ? " *" : ""}</label>
            {options ? <select {...common} defaultValue={name === "status" ? "Active" : ""} onChange={name === "status" ? event => setStatus(event.target.value) : undefined}><option value="">Choose {label.toLowerCase()}</option>{options.map(value => <option key={value}>{value}</option>)}</select>
              : multiline ? <textarea {...common} rows={3} maxLength={maxLength} />
              : <input {...common} type={type ?? "text"} max={type === "date" ? todayInIndia() : undefined} maxLength={maxLength} autoComplete="off" />}
            {errors[name] ? <p id={`${id}-error`} className="mt-1 text-xs text-destructive">{errors[name]}</p> : null}
          </div>;
        })}
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {saved ? <p role="status">Saved on this device. It will upload when you are online.</p> : null}
      <button type="submit" disabled={pending} className="min-h-11 rounded-lg bg-brand-pink px-4 font-semibold text-primary-foreground disabled:opacity-50">{pending ? "Saving…" : "Save on this device"}</button>
    </form>
  );
}

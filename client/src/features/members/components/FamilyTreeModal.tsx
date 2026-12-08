import { useEffect, useMemo, useRef, useState } from "react";
import {
  GitBranch,
  Heart,
  Info,
  Download,
  Printer,
  ArrowRight,
  House,
  List,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { api } from "../../../api";
import type {
  FamilyPerson,
  FamilyPersonInput,
  FamilyRelationship,
  FamilyTreeResponse,
  Household,
  Member,
} from "../../../types";
import { Button } from "../../../components/common/Button";
import { ViewportOverlay } from "../../../components/common/ViewportOverlay";
import { useDialogFocus } from "../../../hooks/useDialogFocus";
import { familyTreeCardSize, familyTreeLayout, relativeLabel } from "../familyTreeLayout";
import { useSocketEvent } from "../../../socket";
import { exportFamilyTree } from '../exportFamilyTree';
import { useFamilyTreeNavigation } from '../useFamilyTreeNavigation';
import './family-tree.css';

const edgeLabel = (edge: FamilyRelationship) =>
  edge.kind === "parent"
    ? `${edge.parent_role} → child`
    : edge.kind === "guardian"
      ? "Guardian → dependent"
      : "Spouses";
export function FamilyTreeModal({
  household,
  members,
  households,
  onClose,
  onViewMember,
}: {
  household: Household;
  members: Member[];
  households: Household[];
  onClose: () => void;
  onViewMember?: (member: Member) => void;
}) {
  const ref = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<FamilyTreeResponse | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState(0),
    [list, setList] = useState(false),
    [manage, setManage] = useState(false);
  const [extended, setExtended] = useState(false);
  useSocketEvent("households:changed", () => setAttempt(a => a + 1));
  useSocketEvent("members:changed", () => setAttempt(a => a + 1));
  const [selected, setSelected] = useState(0),
    [relation, setRelation] = useState("child"),
    [personSource, setPersonSource] = useState<"existing" | "unregistered">("existing"),
    [personSearch, setPersonSearch] = useState(""),
    [alsoLinkSpouse, setAlsoLinkSpouse] = useState(true),
    [other, setOther] = useState(""),
    [name, setName] = useState(""),
    [namedHousehold, setNamedHousehold] = useState(household.id);
  const [editing, setEditing] = useState<number | undefined>(),
    [remove, setRemove] = useState<FamilyRelationship | null>(null),
    [linkMember, setLinkMember] = useState("");
  const pickerInputRef = useRef<HTMLInputElement>(null);
  const unregisteredNameRef = useRef<HTMLInputElement>(null);
  useDialogFocus(ref, onClose, busy);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    api
      .getFamilyTree(household.id, extended)
      .then((value) => {
        if (active) {
          setData(value);
          setSelected((previous) =>
            value.people.some((p) => p.id === previous)
              ? previous
              : value.people.find((p) => p.household_id === household.id)?.id ||
                value.people[0]?.id ||
                0,
          );
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [household.id, attempt, extended]);
  const run = async (work: () => Promise<unknown>, success: string) => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
      setMessage(success);
      setAttempt((a) => a + 1);
      setEditing(undefined);
      setRemove(null);
      setOther("");
      setName("");
      setPersonSearch("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save relationships");
    } finally {
      setBusy(false);
    }
  };
  const people = data?.people || [],
    edges = data?.relationships || [];
  const householdGroups = [...new Set([household.id, ...people.map(p => p.household_id)])]
    .map(id => ({
      id,
      name: id === household.id
        ? household.name
        : households.find(h => h.id === id)?.name || people.find(p => p.household_id === id)?.household_name || "Household not recorded",
      people: people.filter(p => p.household_id === id),
    }));
  const householdLabel = (id: number | null) => id === household.id
    ? "This household"
    : id === null ? "No household" : "Other household";
  const householdStyle = (id: number | null) => id === household.id
    ? "bg-indigo-50 border-indigo-200 text-indigo-700"
    : id === null ? "bg-gray-50 border-gray-200 text-muted" : "bg-amber-50 border-amber-200 text-amber-800";
  const recordedHouseholdRole = (person: FamilyPerson) => {
    const couple = data?.legacy_suggestions?.family_members?.find(entry => ['Husband','Wife'].includes(entry.relationship) && (entry.member_id ? entry.member_id === person.member_id : entry.name.trim().toLowerCase() === person.name.trim().toLowerCase()) && person.household_id === household.id);
    if (couple) return couple.relationship.toLowerCase();
    return (["father", "mother", "guardian"] as const).find(role => {
    const entry = data?.legacy_suggestions?.family_members?.find(entry => entry.relationship.toLowerCase() === role && entry.member_id === person.member_id && person.member_id);
    return !!entry || (person.name.trim().toLowerCase() === String(data?.legacy_suggestions?.[`${role}_name`] || "").trim().toLowerCase() && person.household_id === household.id);
    });
  };
  const connected = people.filter((p) =>
    edges.some((e) => e.from_person_id === p.id || e.to_person_id === p.id) || !!recordedHouseholdRole(p),
  );
  const disconnected = people.filter((p) => !connected.includes(p));
  const layout = familyTreeLayout(connected, edges);
  const navigation = useFamilyTreeNavigation(canvas, !list && connected.length > 0);
  const { zoom, pan, reset } = navigation;
  const activePerson = people.find((p) => p.id === selected);
  const activeSpouse = useMemo(() => {
    if (!selected) return null;
    const spouseEdge = edges.find(
      (e) => e.kind === "spouse" && (e.from_person_id === selected || e.to_person_id === selected),
    );
    if (!spouseEdge) return null;
    const spouseId = spouseEdge.from_person_id === selected ? spouseEdge.to_person_id : spouseEdge.from_person_id;
    return people.find((p) => p.id === spouseId) || null;
  }, [edges, people, selected]);

  const canAlsoLinkSpouse = useMemo(() => {
    if (editing || relation !== "child" || !activeSpouse) return false;
    if (personSource === "existing" && other) {
      let targetPersonId: number | null = null;
      if (other.startsWith("p:")) targetPersonId = Number(other.slice(2));
      else if (other.startsWith("m:")) {
        const memberId = Number(other.slice(2));
        targetPersonId = people.find((p) => p.member_id === memberId)?.id ?? null;
      }
      if (targetPersonId === activeSpouse.id) return false;
      if (
        targetPersonId &&
        edges.some(
          (e) =>
            e.kind === "parent" &&
            e.from_person_id === activeSpouse.id &&
            e.to_person_id === targetPersonId,
        )
      ) {
        return false;
      }
    }
    return true;
  }, [editing, relation, activeSpouse, personSource, other, people, edges]);

  const existingCandidates = useMemo(() => {
    const q = personSearch.trim().toLowerCase();
    const inTree = people
      .filter((p) => p.id !== selected)
      .map((p) => ({
        value: `p:${p.id}`,
        name: p.name,
        meta: p.household_name || "No household",
        tag: "In this tree",
      }));
    const otherMembers = members
      .filter((m) => !people.some((p) => p.member_id === m.id))
      .map((m) => ({
        value: `m:${m.id}`,
        name: `${m.first_name} ${m.last_name}`.trim(),
        meta: `${households.find((h) => h.id === m.household_id)?.name || "No household"}${m.ministry_name ? ` · ${m.ministry_name}` : ""}`,
        tag: "Church member",
      }));
    const combined = [...inTree, ...otherMembers];
    if (!q) return combined.slice(0, 25);
    return combined
      .filter((item) => item.name.toLowerCase().includes(q) || item.meta.toLowerCase().includes(q))
      .slice(0, 25);
  }, [people, members, households, selected, personSearch]);

  const selectedTargetLabel = useMemo(() => {
    if (personSource === "unregistered") return name.trim();
    if (other.startsWith("p:")) {
      const id = Number(other.slice(2));
      return people.find((p) => p.id === id)?.name || "";
    }
    if (other.startsWith("m:")) {
      const id = Number(other.slice(2));
      const m = members.find((mem) => mem.id === id);
      return m ? `${m.first_name} ${m.last_name}`.trim() : "";
    }
    return "";
  }, [personSource, name, other, people, members]);
  const legacyNames = [
    data?.legacy_suggestions?.father_name,
    data?.legacy_suggestions?.mother_name,
    data?.legacy_suggestions?.guardian_name,
    ...(data?.legacy_suggestions?.family_members || [])
      .filter((p) => !p.member_id)
      .map((p) => p.name),
  ].filter((name): name is string => !!name?.trim());
  const pendingNames = [...new Set(legacyNames)].filter(
    (name) => !people.some((person) => person.name === name),
  );
  const exportTree = async (print = false) => {
    const printWindow = print ? window.open('', '_blank') : null;
    if(print && !printWindow) {setError('Allow pop-ups to open the printable family tree.');return;}
    if(printWindow)printWindow.opener=null;
    setBusy(true);
    try { await exportFamilyTree(household.name, people, edges, printWindow); }
    catch { printWindow?.close();setError('Could not export the family tree. Please try again.'); }
    finally { setBusy(false); }
  };
  const personCard = (person: FamilyPerson) => {
    const member = members.find(m => m.id === person.member_id);
    const roles = [
      ...new Set(
        edges
          .filter(
            (e) =>
              e.from_person_id === person.id || e.to_person_id === person.id,
          )
          .map((e) =>
            e.kind === "spouse"
              ? "Spouse"
              : e.kind === "guardian"
                ? e.from_person_id === person.id
                  ? "Guardian"
                  : "Dependent"
                : e.from_person_id === person.id
                  ? e.parent_role!
                  : "Child",
          ),
      ),
    ];
    const role = recordedHouseholdRole(person) || relativeLabel(person.id, selected, edges) || roles.join(" · ") || "Relationship not recorded";
    return (
      <div className="family-card-shell">
      <button
        type="button"
        disabled={busy}
        aria-pressed={selected === person.id}
        onClick={() => {
          setSelected(person.id);
          setEditing(undefined);
          setOther("");
          setName("");
          setLinkMember("");
        }}
        data-family-person={person.id}
        data-household-id={person.household_id ?? "none"}
        style={{ minHeight: familyTreeCardSize.height }}
        className={`family-person-card ${selected === person.id ? 'is-selected' : ''} ${person.household_id !== household.id ? 'is-relative' : ''}`}
      >
        <span className="family-card-top">
        <span title={householdGroups.find(group => group.id === person.household_id)?.name} className={`family-home-badge ${householdStyle(person.household_id)}`}>
          <House aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
          <span>{householdLabel(person.household_id)} · {householdGroups.find(group => group.id === person.household_id)?.name}</span>
        </span>
        <span className={`family-role ${roles.includes('Child') || roles.includes('Dependent') ? 'is-child' : ''}`}>{role}</span>
        </span>
        <span className="family-card-person">
          <span className={`family-avatar family-avatar--${person.id % 4}`}>
            {person.photo_url ? (
              <img
                src={person.photo_url}
                alt=""
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-xs font-semibold">
                {person.name
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((n) => n[0])
                  .join("")}
              </span>
            )}
          {member?.status === 'active' && <span className="family-active-dot" title="Active member" />}
          </span>
          <span className="family-card-identity">
          <span
            title={person.name}
            className="text-sm font-semibold break-words min-w-0 line-clamp-2"
          >
            {person.name}
          </span>
          <span className="family-member-caption">{member?.baptism_status === 'baptized' ? 'Baptized member' : person.member_id ? 'Registered member' : 'Unregistered relative'}{member?.ministry_name ? ` · ${member.ministry_name}` : ''}</span>
          </span>
        </span>
        <span className="family-card-bottom">{member?.age !== undefined ? `Age: ${member.age} yrs` : person.member_id ? 'Member record linked' : 'Family connection'}</span>
      </button>
      {member && onViewMember && <button type="button" className="family-profile-link" disabled={busy} onClick={()=>onViewMember(member)} aria-label={`View profile of ${person.name}`}>View Profile <ArrowRight size={12} aria-hidden="true" /></button>}
      </div>
    );
  };
  const resolveParentRole = (person?: FamilyPerson | null): "father" | "mother" | "parent" => {
    if (!person) return "parent";
    const hRole = recordedHouseholdRole(person);
    if (hRole === "father" || hRole === "husband") return "father";
    if (hRole === "mother" || hRole === "wife") return "mother";
    const linkedMember = person.member_id ? members.find((m) => m.id === person.member_id) : undefined;
    const gender = String(linkedMember?.gender || "").trim().toLowerCase();
    if (gender === "male" || gender === "m") return "father";
    if (gender === "female" || gender === "f") return "mother";
    return "parent";
  };

  const save = () => {
    let target: FamilyPersonInput;
    if (personSource === "existing") {
      if (other.startsWith("p:")) target = { person_id: Number(other.slice(2)) };
      else if (other.startsWith("m:")) target = { member_id: Number(other.slice(2)) };
      else {
        setError("Select a registered church member or switch to 'Not yet registered'.");
        return;
      }
    } else {
      if (!name.trim()) {
        setError("Enter the relative's full name.");
        return;
      }
      target = { name: name.trim(), household_id: namedHousehold || household.id };
    }
    const selectedInput = { person_id: selected };
    const parent = ["father", "mother", "parent"].includes(relation);
    const isDependent = relation === "dependent";
    const isAddingChildOrDependent = !editing && (relation === "child" || isDependent);
    const payload = {
      from: parent || relation === "guardian" ? target : selectedInput,
      to: parent || relation === "guardian" ? selectedInput : target,
      kind: (parent || relation === "child" ? "parent" : isDependent ? "guardian" : relation) as
        | "parent"
        | "guardian"
        | "spouse",
      parent_role: parent
        ? relation
        : relation === "child"
          ? resolveParentRole(activePerson)
          : undefined,
      assign_household_id: isAddingChildOrDependent ? household.id : undefined,
    };
    const targetHouseholdId = (() => {
      if (isAddingChildOrDependent) return household.id;
      if (personSource === "unregistered") return namedHousehold || null;
      if (other.startsWith("p:")) {
        return people.find((p) => p.id === Number(other.slice(2)))?.household_id ?? null;
      }
      if (other.startsWith("m:")) {
        return members.find((m) => m.id === Number(other.slice(2)))?.household_id ?? null;
      }
      return null;
    })();
    const isFromAnotherHousehold = targetHouseholdId !== household.id;
    const shouldLinkSpouse = canAlsoLinkSpouse && Boolean(activeSpouse);
    void run(
      async () => {
        const firstRes = await api.saveFamilyRelationship(payload, editing);
        if (shouldLinkSpouse && activeSpouse) {
          try {
            await api.saveFamilyRelationship({
              from: { person_id: activeSpouse.id },
              to: { person_id: firstRes.to_person_id },
              kind: "parent",
              parent_role: resolveParentRole(activeSpouse),
              assign_household_id: household.id,
            });
          } catch (spouseErr: any) {
            const msg = String(spouseErr?.message || "").toLowerCase();
            if (!msg.includes("already recorded") && !msg.includes("already linked")) {
              throw spouseErr;
            }
          }
        }
        if (isFromAnotherHousehold && !extended) {
          setExtended(true);
        }
      },
      shouldLinkSpouse && activeSpouse
        ? `Child added to ${household.name} household and linked to ${activePerson?.name || "parent"} & ${activeSpouse.name}.`
        : isAddingChildOrDependent
          ? `${isDependent ? "Dependent" : "Child"} added to ${household.name} household.`
          : isFromAnotherHousehold && !extended
            ? "Family relationship saved. Switched to extended view since they belong to another household."
            : "Family relationship saved.",
    );
  };
  const edit = (edge: FamilyRelationship) => {
    setRemove(null);
    setError("");
    setEditing(edge.id);
    setSelected(edge.to_person_id);
    setPersonSource("existing");
    setPersonSearch("");
    setName("");
    setOther(`p:${edge.from_person_id}`);
    setRelation(edge.kind === "parent" ? edge.parent_role || "parent" : edge.kind);
    setManage(true);
  };
  const addChildOverlay = () => (
    <button
      type="button"
      disabled={busy}
      className="family-add-child"
      onClick={() => {
        setManage(true);
        setEditing(undefined);
        setRelation("child");
        setPersonSource("existing");
        setPersonSearch("");
        setOther("");
        setName("");
        setNamedHousehold(household.id);
        // Default the parent to a spouse in this household (e.g. Father/Husband),
        // so a child is never accidentally added under another child.
        const selectedIsSpouse = edges.some(
          (e) => e.kind === "spouse" && (e.from_person_id === selected || e.to_person_id === selected),
        );
        if (!selectedIsSpouse) {
          const couple = edges.find((e) => {
            if (e.kind !== "spouse") return false;
            const a = people.find((p) => p.id === e.from_person_id);
            const b = people.find((p) => p.id === e.to_person_id);
            return a?.household_id === household.id || b?.household_id === household.id;
          });
          if (couple) setSelected(couple.from_person_id);
        }
        setTimeout(() => pickerInputRef.current?.focus(), 50);
      }}
    >
      <span><Plus size={20} aria-hidden="true" /></span>
      <strong>Add Child / Dependent</strong>
      <small>For {activePerson?.name || "selected family member"}</small>
    </button>
  );
  return (
    <ViewportOverlay className="z-[120] bg-slate-950/70 backdrop-blur-sm p-3 sm:p-5 flex items-center justify-center">
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="family-tree-title"
        data-modal-panel
        className="family-tree-dialog bg-white text-charcoal rounded-3xl border border-indigo-100 shadow-2xl w-full max-w-6xl max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden"
      >
        <header
          data-modal-header
          className="p-4 sm:p-5 border-b border-gray-200 flex items-center gap-3 shrink-0"
        >
          <span className="family-tree-brand"><GitBranch aria-hidden="true" className="w-6 h-6" /></span>
          <div className="flex-1 min-w-0">
            <h2
              id="family-tree-title"
              className="font-semibold text-lg text-indigo-950"
            >
              Family Tree
              <span className="family-title-subtitle" aria-hidden="true"> Lineage</span>
              <span className="family-title-badge" aria-hidden="true">{household.name} ({people.filter(p=>p.household_id===household.id).length} members)</span>
            </h2>
            <p className="ui-help break-words">
              {household.name} · {extended ? "Linked family across households" : "This household only"}
            </p>
          </div>
          <Button size="sm" variant="ghost" disabled={busy || !people.length} onClick={()=>void exportTree(true)}><Printer className="w-4 h-4" aria-hidden="true" />Print</Button>
          <Button
            variant="ghost"
            size="icon"
            disabled={busy}
            aria-label="Close family tree"
            onClick={onClose}
          >
            <X aria-hidden="true" className="w-5 h-5" />
          </Button>
        </header>
        <div className="family-tree-toolbar p-4 border-b border-gray-200 flex flex-wrap gap-2 shrink-0">
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-gray-200 text-sm cursor-pointer">
            <input type="checkbox" checked={extended} disabled={busy} onChange={event => {setExtended(event.target.checked);reset();setEditing(undefined);setRemove(null);}} className="accent-indigo-700 w-4 h-4" />
            Include linked parents & relatives
          </label>
          <div className="family-view-switch">
          <Button aria-pressed={!list} onClick={()=>setList(false)}><GitBranch className="w-4 h-4" aria-hidden="true" />Tree View</Button>
          <Button aria-label="List view" aria-pressed={list} onClick={() => setList(true)}>
            <List aria-hidden="true" className="w-4 h-4" />
            List Roster
          </Button>
          </div>
          <span className="family-toolbar-spacer" />
          <Button aria-pressed={manage} onClick={() => setManage(!manage)}>
            <Settings2 aria-hidden="true" className="w-4 h-4" />
            Manage Relationships
          </Button>
          {!list && (
            <>
              <Button
                size="icon"
                aria-label="Zoom out"
                disabled={zoom <= 0.4}
                onClick={() => navigation.zoomBy(-0.1)}
              >
                <Minus aria-hidden="true" className="w-4 h-4" />
              </Button>
              <span className="text-sm self-center tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <Button
                size="icon"
                aria-label="Zoom in"
                disabled={zoom >= 2.5}
                onClick={() => navigation.zoomBy(0.1)}
              >
                <Plus aria-hidden="true" className="w-4 h-4" />
              </Button>
              <Button size="icon" aria-label="Reset view" title="Reset view" onClick={reset}>
                <RotateCcw aria-hidden="true" className="w-4 h-4" />
              </Button>
            </>
          )}
        </div>
        <div data-modal-body className="family-tree-body min-h-0 overflow-y-auto p-4 space-y-4">
          {error && (
            <div
              role="alert"
              className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3 space-y-2"
            >
              <p>{error}</p>
              {!data && (
                <Button onClick={() => setAttempt((a) => a + 1)}>
                  Retry family tree
                </Button>
              )}
            </div>
          )}
          {message && (
            <p role="status" className="text-sm text-emerald-700">
              {message}
            </p>
          )}
          {loading && (
            <p role="status" className="ui-help">
              Loading family tree…
            </p>
          )}
          {data && (
            <div
              className={
                manage
                  ? "grid lg:grid-cols-[minmax(0,1fr)_320px] gap-4"
                  : "space-y-4"
              }
            >
              <section
                className="min-w-0 space-y-4"
                aria-label="Family connections"
              >
                <section aria-label="Households in this view" className="family-household-legend">
                  <div>
                    <h3 className="text-sm font-semibold text-indigo-950">Households in this view</h3>
                    <p className="ui-help">Badges show resident households & family ties.</p>
                  </div>
                  <ul className="flex flex-wrap gap-2">
                    {householdGroups.map(group => (
                      <li key={group.id ?? "none"} className={`family-legend-badge flex items-start gap-2 rounded-xl border px-3 py-2 min-w-0 max-w-full ${householdStyle(group.id)}`}>
                        <House aria-hidden="true" className="w-4 h-4 mt-0.5 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs">{householdLabel(group.id)} · {group.people.length} {group.people.length === 1 ? "person" : "people"}</p>
                          <p className="text-sm font-semibold break-words">{group.name}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                  <span className="family-status-key"><span className="family-status-dot" />Active member</span>
                </section>
                {!connected.length && (
                  <div className="p-6 border border-gray-200 rounded-2xl text-center">
                    <GitBranch
                      aria-hidden="true"
                      className="w-8 h-8 text-indigo-700 mx-auto mb-2"
                    />
                    <p className="font-medium">
                      No confirmed relationships yet
                    </p>
                    <p className="ui-help mt-1">
                      Choose Manage Relationships to connect parents, spouses,
                      and children.
                    </p>
                  </div>
                )}
                {list ? (
                  <div className="space-y-4">
                    {householdGroups.map(group => {
                      const groupPeople = connected.filter(p => p.household_id === group.id);
                      if (!groupPeople.length) return null;
                      return (
                        <section key={group.id ?? "none"} aria-label={`${group.name} family members`} className="space-y-3">
                          <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-indigo-950">
                            {group.name}
                            <span className={`rounded-md border px-2 py-0.5 text-xs ${householdStyle(group.id)}`}>{householdLabel(group.id)}</span>
                          </h3>
                          <ul className="grid sm:grid-cols-2 gap-3">
                            {groupPeople.map(p => <li key={p.id}>{personCard(p)}</li>)}
                          </ul>
                        </section>
                      );
                    })}
                  </div>
                ) : (
                  connected.length > 0 && (
                    <div className="family-tree-canvas-wrap relative">
                      <div
                        ref={canvas}
                        tabIndex={0}
                        aria-label="Scrollable family tree"
                        {...navigation.handlers}
                        data-panning={navigation.dragging || undefined}
                        className="family-tree-canvas overflow-auto max-h-[68vh] bg-gray-50 border border-gray-200 rounded-2xl"
                      >
                        <div
                          style={{
                            width: layout.width * zoom,
                            height: layout.height * zoom,
                            marginInline: "auto",
                          }}
                        >
                          <div
                            className="family-tree-stage relative"
                            style={{
                              width: layout.width,
                              height: layout.height,
                              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                              transformOrigin: "top left",
                            }}
                          >
                            <svg
                              aria-hidden="true"
                              className="absolute inset-0 text-indigo-400 pointer-events-none"
                              width={layout.width}
                              height={layout.height}
                            >
                              {edges.map((edge) => {
                                const a = layout.positions.get(
                                    edge.from_person_id,
                                  ),
                                  b = layout.positions.get(edge.to_person_id);
                                if (!a || !b) return null;
                                const spouse = edge.kind === "spouse";
                                const x1 = a.x + familyTreeCardSize.width / 2,
                                  y1 = a.y + familyTreeCardSize.height,
                                  x2 = b.x + familyTreeCardSize.width / 2,
                                  y2 = b.y + (spouse ? familyTreeCardSize.height : 0);
                                // Share the couple junction only when both spouses are recorded parents.
                                const partner = !spouse && edge.kind === 'parent' ? edges.find(e=>e.kind==='spouse' && [e.from_person_id,e.to_person_id].includes(edge.from_person_id) && edges.some(parent=>parent.kind==='parent' && parent.to_person_id===edge.to_person_id && parent.from_person_id===(e.from_person_id===edge.from_person_id?e.to_person_id:e.from_person_id))) : undefined;
                                const partnerPos = partner ? layout.positions.get(partner.from_person_id===edge.from_person_id?partner.to_person_id:partner.from_person_id) : undefined;
                                const junctionX = partnerPos && partnerPos.y===a.y ? (x1+partnerPos.x+familyTreeCardSize.width/2)/2 : x1;
                                return (
                                  <g key={edge.id} className="family-connection">
                                  <path
                                    d={
                                      spouse
                                        ? `M ${x1} ${y1} V ${y1+40} H ${x2} V ${y2}`
                                        : `M ${junctionX} ${partnerPos && partnerPos.y===a.y ? y1+40 : y1} V ${y1+64} H ${x2} V ${y2}`
                                    }
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeDasharray={
                                      edge.kind === "guardian" ? "6 4" : undefined
                                    }
                                  />
                                  {spouse && <g transform={`translate(${(x1+x2)/2},${y1+40})`}><circle r="13" className="family-couple-junction" /><Heart x="-6" y="-6" width="12" height="12" fill="currentColor" strokeWidth="0" /></g>}
                                  </g>
                                );
                              })}
                            </svg>
                            {connected.map((person) => {
                              const pos = layout.positions.get(person.id)!;
                              return (
                                <div
                                  key={person.id}
                                  className="family-tree-node absolute"
                                  style={{
                                    left: pos.x,
                                    top: pos.y,
                                    width: familyTreeCardSize.width,
                                    height: familyTreeCardSize.height,
                                  }}
                                >
                                  {personCard(person)}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                      {people.length > 0 && addChildOverlay()}
                    </div>
                  )
                )}
                {!list && people.length > 0 && connected.length === 0 && (
                  <div className="flex justify-center pt-1">{addChildOverlay()}</div>
                )}
                {(list || manage) && edges.length > 0 && (
                  <ul
                    className="space-y-2 text-xs"
                    aria-label="Recorded relationships"
                  >
                    {edges.map((edge) => (
                      <li
                        key={edge.id}
                        className="flex flex-wrap items-center gap-2 border-b border-gray-200 pb-2"
                      >
                        <span className="flex-1 capitalize">
                          {
                            people.find((p) => p.id === edge.from_person_id)
                              ?.name
                          }{" "}
                          · {edgeLabel(edge)} ·{" "}
                          {people.find((p) => p.id === edge.to_person_id)?.name}
                        </span>
                        {manage && (
                          <>
                            <Button
                              size="sm"
                              disabled={busy}
                              onClick={() => edit(edge)}
                            >
                              Edit relationship
                            </Button>
                            <Button
                              size="icon"
                              disabled={busy}
                              variant="ghost"
                              aria-label={`Remove relationship ${edge.id}`}
                              onClick={() => setRemove(edge)}
                            >
                              <Trash2 aria-hidden="true" className="w-4 h-4" />
                            </Button>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {disconnected.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="font-semibold text-sm text-indigo-950">
                      Relationships not yet recorded
                    </h3>
                    <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {disconnected.map((p) => (
                        <li key={p.id}>{personCard(p)}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {pendingNames.length > 0 && (
                  <section
                    className="space-y-2 border-t border-gray-200 pt-3"
                    aria-label="Household names awaiting confirmation"
                  >
                    <h3 className="text-sm font-semibold text-indigo-950">
                      Household names awaiting confirmation
                    </h3>
                    <p className="ui-help">
                      These names were recorded in the household. Choose their
                      relationship explicitly before adding them to the tree.
                    </p>
                    {pendingNames.map((name) => (
                      <div
                        key={name}
                        className="flex flex-wrap gap-2 items-center text-sm"
                      >
                        <span className="flex-1">{name}</span>
                        <Button
                          size="sm"
                          disabled={busy}
                          onClick={() => {
                            setManage(true);
                            setEditing(undefined);
                            setPersonSource("unregistered");
                            setPersonSearch("");
                            setOther("");
                            setName(name);
                            setRelation("parent");
                          }}
                        >
                          Use name in relationship form
                        </Button>
                      </div>
                    ))}
                  </section>
                )}
              </section>
              {manage && (
                <section
                  aria-label="Manage family relationships"
                  className="family-manager space-y-4 p-4 border border-indigo-100 rounded-2xl self-start"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-indigo-950 flex items-center gap-2">
                        <UserRound aria-hidden="true" className="w-4 h-4" />
                        {editing
                          ? "Edit Relationship"
                          : relation === "child" || relation === "dependent"
                            ? "Add Child / Dependent"
                            : "Manage Relationships"}
                      </h3>
                      {activePerson && !editing && (
                        <p className="text-xs text-muted mt-0.5">
                          Selected: <strong className="text-charcoal">{activePerson.name}</strong>
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label="Close relationship panel"
                      className="p-1 rounded-lg text-muted hover:text-charcoal hover:bg-gray-100 cursor-pointer"
                      onClick={() => setManage(false)}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {remove && (
                    <div
                      role="alert"
                      className="space-y-2 bg-rose-50 border border-rose-200 p-3 rounded-xl text-sm"
                    >
                      <p>
                        Remove this relationship? Both people and their records
                        will remain.
                      </p>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          pending={busy}
                          onClick={() =>
                            void run(
                              () => api.removeFamilyRelationship(remove.id),
                              "Relationship removed.",
                            )
                          }
                        >
                          Remove link
                        </Button>
                        <Button size="sm" disabled={busy} onClick={() => setRemove(null)}>
                          Keep link
                        </Button>
                      </div>
                    </div>
                  )}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      save();
                    }}
                    className="space-y-3.5"
                  >
                    <label className="ui-field">
                      {relation === "child" ? "Parent" : relation === "dependent" ? "Guardian" : "Selected family member"}
                      <select
                        required
                        disabled={busy || !!editing}
                        className="ui-input mt-1"
                        value={selected || ""}
                        onChange={(e) => {
                          const nextId = Number(e.target.value);
                          setSelected(nextId);
                          if (other === `p:${nextId}`) setOther("");
                          setLinkMember("");
                        }}
                      >
                        <option value="">Select a person</option>
                        {people.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="ui-field">
                      {editing ? "Relationship type" : "What are you adding?"}
                      <select
                        className="ui-input mt-1"
                        disabled={busy}
                        value={relation}
                        onChange={(e) => setRelation(e.target.value)}
                      >
                        <option value="child">Child (son / daughter)</option>
                        <option value="dependent">Dependent (under guardian)</option>
                        <option value="spouse">Spouse (husband / wife)</option>
                        <option value="father">Father</option>
                        <option value="mother">Mother</option>
                        <option value="parent">Parent</option>
                        <option value="guardian">Guardian</option>
                      </select>
                    </label>

                    {/* 2-Tab Person Source Toggle */}
                    <div className="space-y-2">
                      <span className="text-xs font-medium text-charcoal block">
                        Is this person already a registered church member?
                      </span>
                      <div className="family-source-tabs" role="group" aria-label="Person registration status">
                        <button
                          type="button"
                          aria-pressed={personSource === "existing"}
                          disabled={busy}
                          onClick={() => {
                            setPersonSource("existing");
                            setName("");
                            setTimeout(() => pickerInputRef.current?.focus(), 0);
                          }}
                          className={`family-source-tab ${personSource === "existing" ? "is-active" : ""}`}
                        >
                          Registered Member
                        </button>
                        <button
                          type="button"
                          aria-pressed={personSource === "unregistered"}
                          disabled={busy}
                          onClick={() => {
                            setPersonSource("unregistered");
                            setOther("");
                            setPersonSearch("");
                            setTimeout(() => unregisteredNameRef.current?.focus(), 0);
                          }}
                          className={`family-source-tab ${personSource === "unregistered" ? "is-active" : ""}`}
                        >
                          Not Yet Registered
                        </button>
                      </div>
                    </div>

                    {personSource === "existing" ? (
                      <div className="space-y-2">
                        {other && selectedTargetLabel ? (
                          <div className="family-selected-person">
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-charcoal truncate">{selectedTargetLabel}</p>
                              <p className="text-[11px] text-muted">
                                {other.startsWith("p:") ? "Already in this family tree" : "Registered church member"}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={busy}
                              className="text-xs font-medium text-indigo hover:underline shrink-0 cursor-pointer"
                              onClick={() => {
                                setOther("");
                                setPersonSearch("");
                                setTimeout(() => pickerInputRef.current?.focus(), 0);
                              }}
                            >
                              Change
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            <div className="relative">
                              <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <input
                                ref={pickerInputRef}
                                type="text"
                                aria-label="Search registered church members"
                                disabled={busy}
                                placeholder="Search member name or household..."
                                className="ui-input !pl-8 !pr-7 text-xs"
                                value={personSearch}
                                onChange={(e) => setPersonSearch(e.target.value)}
                              />
                              {personSearch && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  aria-label="Clear search"
                                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-charcoal cursor-pointer"
                                  onClick={() => setPersonSearch("")}
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                            <div className="family-candidate-list" role="listbox" aria-label="Matching church members">
                              {existingCandidates.length === 0 ? (
                                <div className="p-3 text-center space-y-1.5">
                                  <p className="text-xs text-muted">No matching registered member found.</p>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    className="text-xs font-medium text-indigo hover:underline cursor-pointer"
                                    onClick={() => {
                                      setPersonSource("unregistered");
                                      setName(personSearch.trim());
                                      setOther("");
                                      setTimeout(() => unregisteredNameRef.current?.focus(), 0);
                                    }}
                                  >
                                    Add "{personSearch.trim() || "relative"}" as unregistered instead
                                  </button>
                                </div>
                              ) : (
                                existingCandidates.map((item) => (
                                  <button
                                    key={item.value}
                                    type="button"
                                    role="option"
                                    disabled={busy}
                                    aria-selected={other === item.value}
                                    onClick={() => {
                                      setOther(item.value);
                                      setPersonSearch("");
                                    }}
                                    className="family-candidate-row"
                                  >
                                    <div className="min-w-0 text-left">
                                      <p className="text-xs font-medium text-charcoal truncate">{item.name}</p>
                                      <p className="text-[11px] text-muted truncate">{item.meta}</p>
                                    </div>
                                    <span className="family-candidate-tag">{item.tag}</span>
                                  </button>
                                ))
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <label className="ui-field">
                          Full name *
                          <input
                            ref={unregisteredNameRef}
                            required
                            maxLength={255}
                            disabled={busy}
                            placeholder="e.g. Juan Remot"
                            className="ui-input mt-1"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                          />
                        </label>
                        <label className="ui-field">
                          Household
                          <select
                            disabled={busy}
                            className="ui-input mt-1"
                            value={namedHousehold || ""}
                            onChange={(e) => setNamedHousehold(Number(e.target.value))}
                          >
                            <option value="">Unknown household</option>
                            {households.map((h) => (
                              <option key={h.id} value={h.id}>
                                {h.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    )}

                    {/* Children are automatically linked to both spouses */}
                    {canAlsoLinkSpouse && activeSpouse && (
                      <div className="family-spouse-option">
                        <Heart className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" style={{ color: "var(--tree-accent)" }} />
                        <span>
                          Will be added as child of <strong>{activePerson?.name}</strong> and <strong>{activeSpouse.name}</strong> automatically.
                        </span>
                      </div>
                    )}

                    {/* Live Plain-English Preview */}
                    {activePerson && selectedTargetLabel && (
                      <div className="family-preview-box" aria-live="polite">
                        <span className="family-preview-eyebrow">Preview before saving</span>
                        <p className="text-xs text-charcoal mt-1 leading-relaxed">
                          {relation === "child" ? (
                            <>
                              <strong>{activePerson.name}</strong>{" "}
                              <span className="text-muted capitalize">({resolveParentRole(activePerson)})</span> →{" "}
                              <strong>{selectedTargetLabel}</strong> <span className="text-muted">(Child)</span>
                              {canAlsoLinkSpouse && activeSpouse && (
                                <span className="block text-[11px] text-indigo-700 mt-0.5">
                                  + Also linked to {activeSpouse.name} ({resolveParentRole(activeSpouse)})
                                </span>
                              )}
                              {!editing && (
                                <span className="block text-[11px] text-emerald-700 mt-0.5">
                                  Added as a member of <strong>{household.name}</strong> household
                                </span>
                              )}
                            </>
                          ) : relation === "dependent" ? (
                            <>
                              <strong>{activePerson.name}</strong> <span className="text-muted">(Guardian)</span> →{" "}
                              <strong>{selectedTargetLabel}</strong> <span className="text-muted">(Dependent)</span>
                              {!editing && (
                                <span className="block text-[11px] text-emerald-700 mt-0.5">
                                  Added as a member of <strong>{household.name}</strong> household
                                </span>
                              )}
                            </>
                          ) : relation === "spouse" ? (
                            <>
                              <strong>{activePerson.name}</strong> ↔ <strong>{selectedTargetLabel}</strong>{" "}
                              <span className="text-muted">(Spouses)</span>
                            </>
                          ) : (
                            <>
                              <strong>{selectedTargetLabel}</strong>{" "}
                              <span className="text-muted capitalize">({relation})</span> →{" "}
                              <strong>{activePerson.name}</strong>
                            </>
                          )}
                        </p>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        type="submit"
                        variant="primary"
                        pending={busy}
                        disabled={!selected || loading || !selectedTargetLabel}
                      >
                        {editing
                          ? "Save changes"
                          : relation === "child"
                            ? "Add child"
                            : relation === "dependent"
                              ? "Add dependent"
                              : "Save relationship"}
                      </Button>
                      {editing && (
                        <Button
                          disabled={busy}
                          onClick={() => {
                            setEditing(undefined);
                            setOther("");
                            setPersonSearch("");
                          }}
                        >
                          Cancel edit
                        </Button>
                      )}
                    </div>
                  </form>

                  {activePerson && !activePerson.member_id && (
                    <div className="border-t border-gray-200 pt-3 space-y-3">
                      <p className="ui-help">
                        Link {activePerson.name} to their registered member
                        record. Review the identity before confirming.
                      </p>
                      <label className="ui-field">
                        Registered member
                        <select
                          className="ui-input mt-1"
                          value={linkMember}
                          disabled={busy}
                          onChange={(e) => setLinkMember(e.target.value)}
                        >
                          <option value="">Choose member</option>
                          {members.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.first_name} {m.last_name} ·{" "}
                              {m.birthdate?.slice(0, 10)} ·{" "}
                              {households.find((h) => h.id === m.household_id)
                                ?.name || "No household"}
                            </option>
                          ))}
                        </select>
                      </label>
                      <Button
                        pending={busy}
                        disabled={!linkMember}
                        onClick={() =>
                          void run(
                            () =>
                              api.linkFamilyPerson(
                                activePerson.id,
                                Number(linkMember),
                              ),
                            "Relative linked to registered member.",
                          )
                        }
                      >
                        Confirm member link
                      </Button>
                    </div>
                  )}

                  <details className="border-t border-gray-200 pt-2.5 text-xs text-muted">
                    <summary className="cursor-pointer font-medium text-charcoal hover:text-indigo select-none">
                      How household links work
                    </summary>
                    <div className="mt-2 space-y-1.5 leading-relaxed">
                      <p>
                        Only the relationship link changes here — household assignments stay the same.
                      </p>
                      <p>
                        Husband and Wife connect as spouses. Recorded children connect to them as parents; guardians connect separately. Manual corrections are preserved.
                      </p>
                      {(data.legacy_suggestions?.father_name ||
                        data.legacy_suggestions?.mother_name) && (
                        <p>
                          Recorded household names:{" "}
                          {[
                            data.legacy_suggestions.father_name,
                            data.legacy_suggestions.mother_name,
                          ]
                            .filter(Boolean)
                            .join(", ")}
                        </p>
                      )}
                    </div>
                  </details>
                </section>
              )}
            </div>
          )}
        </div>
        <footer
          data-modal-footer
          className="family-tree-footer p-4 border-t border-gray-200 flex justify-end shrink-0"
        >
          <p className="family-tree-tip"><Info size={14} aria-hidden="true" /><span>Drag to move · Ctrl + scroll to zoom · Select a member to explore relationships.</span></p>
          <Button variant="primary" disabled={busy || !people.length} onClick={()=>void exportTree()}><Download className="w-4 h-4" aria-hidden="true" />Export Tree PDF</Button>
          <Button disabled={busy} onClick={onClose}>
            Close
          </Button>
        </footer>
      </div>
    </ViewportOverlay>
  );
}

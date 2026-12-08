import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Edit3,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api } from "../api";
import { useToast } from "../context/ToastContext";
import { useSocketEvent } from "../socket";
import type { ChurchMilestone } from "../types";
import { PageHeader } from "../components/common/PageHeader";
import { Button } from "../components/common/Button";
import { ModalPanel } from "../components/common/ModalPanel";
import { ViewportOverlay } from "../components/common/ViewportOverlay";
import { ListSkeleton } from "../components/common/SkeletonLoader";
import "./milestones.css";

async function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Selected file is not a valid image."));
      img.onload = () => {
        const maxWidth = 1400;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Unable to process image."));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.84));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export const MilestonesPage: React.FC = () => {
  const { showToast } = useToast();

  const [milestones, setMilestones] = useState<ChurchMilestone[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);

  // Add / Edit Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ChurchMilestone | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(saving);
  savingRef.current = saving;
  const modalRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Form fields
  const [isPresent, setIsPresent] = useState(false);
  const [year, setYear] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [photoAlt, setPhotoAlt] = useState("");
  const [photoCaption, setPhotoCaption] = useState("");
  const [isPublished, setIsPublished] = useState(true);

  const loadMilestones = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const data = await api.getAdminMilestones();
      setMilestones(Array.isArray(data) ? data : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load church milestones.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMilestones(false);
  }, [loadMilestones]);

  useSocketEvent("milestones:changed", () => {
    void loadMilestones(true);
  });

  useEffect(() => {
    if (!modalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    modalRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !savingRef.current) setModalOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [modalOpen]);

  const stats = useMemo(() => {
    const published = milestones.filter((m) => m.is_published).length;
    return {
      total: milestones.length,
      published,
      drafts: milestones.length - published,
    };
  }, [milestones]);

  const openCreateModal = () => {
    setEditing(null);
    setIsPresent(false);
    setYear("");
    setTitle("");
    setDescription("");
    setPhotoUrl("");
    setPhotoAlt("");
    setPhotoCaption("");
    setIsPublished(true);
    setModalOpen(true);
  };

  const openEditModal = (item: ChurchMilestone) => {
    setEditing(item);
    setIsPresent(Boolean(item.is_present));
    setYear(item.year ? String(item.year) : "");
    setTitle(item.title || "");
    setDescription(item.description || "");
    setPhotoUrl(item.photo_url || "");
    setPhotoAlt(item.photo_alt || "");
    setPhotoCaption(item.photo_caption || "");
    setIsPublished(Boolean(item.is_published));
    setModalOpen(true);
  };

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showToast("Please select a valid image file (PNG, JPG, WebP).", "error");
      return;
    }
    try {
      const compressed = await compressImageFile(file);
      setPhotoUrl(compressed);
      if (!photoAlt.trim() && title.trim()) {
        setPhotoAlt(title.trim());
      }
      showToast("Photo ready to save.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to process image.", "error");
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim() || saving) return;
    setSaving(true);
    try {
      const payload = {
        year: isPresent ? null : (year.trim() ? Number(year.trim()) : null),
        title: title.trim(),
        description: description.trim(),
        photo_url: photoUrl.trim() || null,
        photo_alt: photoAlt.trim() || null,
        photo_caption: photoCaption.trim() || null,
        is_present: isPresent,
        is_published: isPublished,
      };
      if (editing) {
        await api.updateMilestone(editing.id, payload);
        showToast("Milestone updated.", "success");
      } else {
        await api.createMilestone(payload);
        showToast("Milestone added to Church Story.", "success");
      }
      setModalOpen(false);
      await loadMilestones(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to save milestone.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePublished = async (item: ChurchMilestone) => {
    if (busyId !== null) return;
    setBusyId(item.id);
    try {
      await api.updateMilestone(item.id, { is_published: !item.is_published });
      await loadMilestones(true);
      showToast(
        !item.is_published
          ? `"${item.title}" is now published on the public landing page.`
          : `"${item.title}" moved to drafts.`,
        "success"
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to update visibility.", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= milestones.length || busyId !== null) return;
    const current = milestones[index];
    const neighbor = milestones[targetIndex];
    if (current.is_present !== neighbor.is_present) {
      showToast("Present milestones always appear at the end of the timeline.", "info");
      return;
    }

    setBusyId(current.id);
    try {
      const currentOrder = current.sort_order === neighbor.sort_order ? index * 10 : current.sort_order;
      const neighborOrder = current.sort_order === neighbor.sort_order ? targetIndex * 10 : neighbor.sort_order;
      await Promise.all([
        api.updateMilestone(current.id, { sort_order: neighborOrder }),
        api.updateMilestone(neighbor.id, { sort_order: currentOrder }),
      ]);
      await loadMilestones(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to reorder milestones.", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: ChurchMilestone) => {
    if (busyId !== null) return;
    if (!window.confirm(`Delete milestone "${item.title}"? This will remove it from the public landing page.`)) {
      return;
    }
    setBusyId(item.id);
    try {
      await api.deleteMilestone(item.id);
      await loadMilestones(true);
      showToast("Milestone deleted.", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to delete milestone.", "error");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="milestones-page space-y-5 text-charcoal">
      <PageHeader
        icon={<BookOpen />}
        title="Church Story / Milestones"
        description="Curate the historical timeline displayed on the public Daet Presbyterian Church landing page."
        actions={
          <div className="flex items-center gap-2">
            <Button disabled={loading} onClick={() => void loadMilestones(false)}>
              <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
              Refresh
            </Button>
            <Button variant="primary" onClick={openCreateModal}>
              <Plus size={15} />
              Add milestone
            </Button>
          </div>
        }
      />

      {/* Summary Strip */}
      <div className="ms-kpi-strip" aria-label="Milestones summary">
        <div className="ms-kpi-cell">
          <span className="ms-kpi-label">Total Milestones</span>
          <span className="ms-kpi-value">{stats.total}</span>
        </div>
        <div className="ms-kpi-cell">
          <span className="ms-kpi-label">Published on Landing Page</span>
          <span className="ms-kpi-value">{stats.published}</span>
        </div>
        <div className="ms-kpi-cell">
          <span className="ms-kpi-label">Drafts / Hidden</span>
          <span className="ms-kpi-value">{stats.drafts}</span>
        </div>
      </div>

      {/* Timeline List */}
      {error ? (
        <div role="alert" className="ms-panel p-6 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-rose-600">{error}</p>
          <Button size="sm" onClick={() => void loadMilestones(false)}>
            Retry
          </Button>
        </div>
      ) : loading ? (
        <div className="ms-panel p-6">
          <ListSkeleton count={4} />
        </div>
      ) : milestones.length === 0 ? (
        <div className="ms-panel p-10 text-center space-y-3">
          <BookOpen size={28} className="mx-auto text-muted" />
          <p className="text-sm font-semibold">No church milestones yet</p>
          <p className="text-xs text-muted max-w-md mx-auto">
            Add key moments in Daet Presbyterian Church&apos;s history to display on the public Our Story timeline.
          </p>
          <Button variant="primary" onClick={openCreateModal}>
            <Plus size={14} />
            Add first milestone
          </Button>
        </div>
      ) : (
        <div className="ms-panel">
          <div className="px-5 py-3.5 border-b border-[var(--ui-border)] bg-[var(--ui-subtle)] flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">Our Story Timeline Preview ({milestones.length})</h2>
            <span className="text-xs text-muted">
              Ordered chronologically; Present milestones appear last
            </span>
          </div>

          <div className="ms-timeline">
            {milestones.map((item, idx) => {
              const isBusy = busyId === item.id;
              const canMoveUp = idx > 0 && milestones[idx - 1].is_present === item.is_present;
              const canMoveDown = idx < milestones.length - 1 && milestones[idx + 1].is_present === item.is_present;

              return (
                <article
                  key={item.id}
                  className={`ms-card ${!item.is_published ? "is-draft" : ""}`}
                >
                  {/* Year / Present column */}
                  <div className="flex flex-col items-start gap-2">
                    <span className={`ms-year-pill ${item.is_present ? "is-present" : ""}`}>
                      {item.is_present ? "Present" : item.year || "Year TBD"}
                    </span>
                    <span
                      className={`ms-status-badge ${
                        item.is_published ? "ms-status-badge--published" : "ms-status-badge--draft"
                      }`}
                    >
                      {item.is_published ? <Eye size={11} /> : <EyeOff size={11} />}
                      {item.is_published ? "Published" : "Draft"}
                    </span>
                  </div>

                  {/* Content + Photo preview */}
                  <div className="min-w-0 space-y-2.5">
                    <h3 className="text-base font-semibold leading-snug break-words">{item.title}</h3>
                    <p className="text-sm text-muted leading-relaxed whitespace-pre-wrap break-words">
                      {item.description}
                    </p>
                    {item.photo_url && (
                      <figure className="pt-1 space-y-1">
                        <img
                          src={item.photo_url}
                          alt={item.photo_alt || item.title}
                          className="ms-photo-thumb"
                        />
                        {item.photo_caption && (
                          <figcaption className="text-xs text-muted italic">
                            {item.photo_caption}
                          </figcaption>
                        )}
                      </figure>
                    )}
                  </div>

                  {/* Row Actions */}
                  <div className="flex flex-wrap sm:flex-col items-end gap-1.5 shrink-0">
                    <div className="flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="secondary"
                        disabled={!canMoveUp || busyId !== null}
                        aria-label={`Move ${item.title} up`}
                        title="Move up"
                        onClick={() => void handleMove(idx, -1)}
                      >
                        <ArrowUp size={14} />
                      </Button>
                      <Button
                        size="icon"
                        variant="secondary"
                        disabled={!canMoveDown || busyId !== null}
                        aria-label={`Move ${item.title} down`}
                        title="Move down"
                        onClick={() => void handleMove(idx, 1)}
                      >
                        <ArrowDown size={14} />
                      </Button>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        disabled={busyId !== null}
                        pending={isBusy}
                        onClick={() => void handleTogglePublished(item)}
                      >
                        {item.is_published ? <EyeOff size={13} /> : <Eye size={13} />}
                        {item.is_published ? "Unpublish" : "Publish"}
                      </Button>
                      <Button
                        size="sm"
                        disabled={busyId !== null}
                        onClick={() => openEditModal(item)}
                      >
                        <Edit3 size={13} />
                        Edit
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        disabled={busyId !== null}
                        aria-label={`Delete ${item.title}`}
                        title="Delete milestone"
                        onClick={() => void handleDelete(item)}
                      >
                        <Trash2 size={14} className="text-rose-500" />
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* Add / Edit Milestone Modal */}
      {modalOpen && (
        <ViewportOverlay
          className="z-[100] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setModalOpen(false);
          }}
        >
          <ModalPanel
            ref={modalRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={editing ? "Edit church milestone" : "Add church milestone"}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-surface)] p-6 space-y-4 shadow-2xl outline-none"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">
                  {editing ? "Edit church milestone" : "Add church milestone"}
                </h2>
                <p className="text-xs text-muted mt-0.5">
                  Published milestones appear automatically on the public DPC Landing Page.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                className="ui-button ui-button--secondary ui-button--icon"
                onClick={() => !saving && setModalOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid sm:grid-cols-[160px_1fr] gap-3 items-end">
                <label className="block ui-field">
                  Year
                  <input
                    type="number"
                    min={1800}
                    max={2200}
                    disabled={isPresent || saving}
                    placeholder={isPresent ? "Present" : "e.g. 2007"}
                    className="ui-input mt-1 disabled:opacity-50"
                    value={isPresent ? "" : year}
                    onChange={(e) => setYear(e.target.value)}
                  />
                </label>

                <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border border-[var(--ui-border)] bg-[var(--ui-subtle)] text-xs font-medium cursor-pointer h-[42px]">
                  <input
                    type="checkbox"
                    checked={isPresent}
                    disabled={saving}
                    onChange={(e) => setIsPresent(e.target.checked)}
                  />
                  <span>Today / Present milestone (always shown last)</span>
                </label>
              </div>

              <label className="block ui-field">
                Title *
                <input
                  type="text"
                  required
                  maxLength={200}
                  disabled={saving}
                  placeholder="e.g. Daet Presbyterian Church begins"
                  className="ui-input mt-1"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>

              <label className="block ui-field">
                Description *
                <textarea
                  rows={4}
                  required
                  maxLength={4000}
                  disabled={saving}
                  placeholder="Share the story of this milestone..."
                  className="ui-input mt-1"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>

              {/* Photo Upload or URL */}
              <div className="rounded-xl border border-[var(--ui-border)] bg-[var(--ui-subtle)] p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold flex items-center gap-1.5">
                    <ImageIcon size={14} className="text-muted" />
                    Milestone Photo (optional)
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={handlePhotoFileChange}
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={saving}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload size={13} />
                      Upload photo
                    </Button>
                    {photoUrl && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={saving}
                        onClick={() => {
                          setPhotoUrl("");
                          setPhotoCaption("");
                          setPhotoAlt("");
                        }}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                </div>

                <label className="block text-xs">
                  <span className="text-muted">Or paste an image URL</span>
                  <input
                    type="text"
                    disabled={saving}
                    placeholder="https://... or upload an image above"
                    className="ui-input mt-1"
                    value={photoUrl.startsWith("data:image/") ? "" : photoUrl}
                    onChange={(e) => setPhotoUrl(e.target.value)}
                  />
                </label>

                {photoUrl && (
                  <div className="space-y-2">
                    <img
                      src={photoUrl}
                      alt={photoAlt || title || "Milestone preview"}
                      className="w-full max-h-48 object-cover rounded-xl border border-[var(--ui-border)]"
                    />
                    <div className="grid sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        maxLength={300}
                        disabled={saving}
                        placeholder="Photo caption (optional)"
                        className="ui-input"
                        value={photoCaption}
                        onChange={(e) => setPhotoCaption(e.target.value)}
                      />
                      <input
                        type="text"
                        maxLength={255}
                        disabled={saving}
                        placeholder="Alt text for accessibility (optional)"
                        className="ui-input"
                        value={photoAlt}
                        onChange={(e) => setPhotoAlt(e.target.value)}
                      />
                    </div>
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2.5 text-xs font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPublished}
                  disabled={saving}
                  onChange={(e) => setIsPublished(e.target.checked)}
                />
                <span>Published (visible on the public DPC Landing Page)</span>
              </label>

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--ui-border)]">
                <Button type="button" disabled={saving} onClick={() => setModalOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  pending={saving}
                  disabled={!title.trim() || !description.trim()}
                >
                  {editing ? "Save changes" : "Create milestone"}
                </Button>
              </div>
            </form>
          </ModalPanel>
        </ViewportOverlay>
      )}
    </section>
  );
};

"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/account-api";
import { useAccount } from "@/lib/use-account";

type Props = {
  slug: string;
  images: ReadonlyArray<{ src: string; alt: string }>;
};

type ActivityImage = { src: string; alt: string };
type Reaction = { count: number; liked: boolean };

export default function ActivityPost({ slug, images }: Props) {
  const { profile, officer, ready, error: accountError } = useAccount();
  const canReact = Boolean(profile || officer);
  const reactionKey = `${slug}:${profile?.id ?? officer?.name ?? "anonymous"}`;
  const [state, setState] = useState<{ key: string; value: Reaction | null; error: string }>({ key: "", value: null, error: "" });
  const reaction = state.key === reactionKey ? state.value : null;
  const loadError = state.key === reactionKey ? state.error : "";
  const [selectedImage, setSelectedImage] = useState<ActivityImage | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [saveError, setSaveError] = useState({ key: "", message: "" });
  const error = accountError || loadError || (saveError.key === reactionKey ? saveError.message : "");

  useEffect(() => {
    if (!ready || accountError) return;
    const controller = new AbortController();
    void api<Reaction>(`/api/activity-reactions/${slug}`, "GET", undefined, controller.signal).then(value => {
      if (!controller.signal.aborted) setState({ key: reactionKey, value, error: "" });
    }).catch(cause => {
      if (!controller.signal.aborted) setState({ key: reactionKey, value: null, error: cause instanceof Error ? cause.message : "Reactions are temporarily unavailable. Refresh the page to try again." });
    });
    return () => controller.abort();
  }, [slug, reactionKey, ready, accountError]);

  useEffect(() => {
    if (!selectedImage) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedImage(null);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [selectedImage]);

  async function toggleLike() {
    if (!canReact || !ready || !reaction || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError({ key: reactionKey, message: "" });
    try {
      const value = await api<Reaction>(`/api/activity-reactions/${slug}`, "POST", { reaction: "like", liked: !reaction.liked });
      setState(current => current.key === reactionKey ? { key: reactionKey, value, error: "" } : current);
    } catch (cause) {
      setSaveError({ key: reactionKey, message: cause instanceof Error ? cause.message : "The reaction could not be saved." });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="activity-post">
      <div className="activity-gallery">
        {images.map((image, index) => (
          <button className={index === 0 ? "activity-image activity-image-feature" : "activity-image"} key={image.src} type="button" onClick={() => setSelectedImage(image)} aria-label={`View ${image.alt} larger`}>
            <Image src={image.src} alt={image.alt} fill sizes={index === 0 ? "(max-width: 760px) 100vw, 66vw" : "(max-width: 760px) 100vw, 33vw"} quality={75} />
          </button>
        ))}
      </div>
      <div className="activity-actions">
        {!ready || canReact || accountError ? (
          <button className={`reaction-button${reaction?.liked ? " is-liked" : ""}`} type="button" onClick={toggleLike} disabled={saving || !ready || !reaction || Boolean(accountError)} aria-pressed={reaction?.liked ?? false} aria-busy={saving || !ready || (!reaction && !error)}>
            <span aria-hidden="true">♥</span> {!ready ? "Checking sign-in…" : accountError ? "Sign-in unavailable" : saving ? "Saving…" : reaction ? `${reaction.liked ? "Liked" : "Like"} · ${reaction.count}` : loadError ? "Likes unavailable" : "Loading likes…"}
          </button>
        ) : (
          <Link className="reaction-button" href="/login">Sign in to like{reaction ? ` · ${reaction.count}` : ""}</Link>
        )}
      </div>
      {error && <p className="activity-error" role="status">{error}</p>}
      {selectedImage && (
        <div className="activity-lightbox" role="dialog" aria-modal="true" aria-label="Expanded activity image" onClick={() => setSelectedImage(null)}>
          <button className="activity-lightbox-close" type="button" onClick={() => setSelectedImage(null)} aria-label="Close expanded image">×</button>
          <Image src={selectedImage.src} alt={selectedImage.alt} fill sizes="100vw" quality={85} onClick={(event) => event.stopPropagation()} />
        </div>
      )}
    </div>
  );
}

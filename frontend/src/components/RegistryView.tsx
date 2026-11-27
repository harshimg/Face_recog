"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus, Search, Trash2, UserCheck } from "lucide-react";
import {
  deleteIdentity,
  fetchIdentities,
  resolveMediaUrl,
} from "@/lib/api";
import type { IdentityOut } from "@/lib/types";
import { useAppContext } from "./AppContext";
import { EnrollModal } from "./EnrollModal";

export function RegistryView() {
  const { refreshHealth } = useAppContext();
  const [identities, setIdentities] = useState<IdentityOut[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [sampleTarget, setSampleTarget] = useState<IdentityOut | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchIdentities(search);
      setIdentities(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load identities");
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const t = window.setTimeout(load, 150);
    return () => window.clearTimeout(t);
  }, [load]);

  const handleDelete = async (id: string) => {
    try {
      await deleteIdentity(id);
      setConfirmDeleteId(null);
      await load();
      await refreshHealth();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete identity");
    }
  };

  const totalEmbeddings = identities.reduce((acc, i) => acc + i.embedding_count, 0);

  return (
    <div className="h-full flex flex-col bg-[#000000]">
      {/* Top Action Bar */}
      <div className="shrink-0 border-b border-[#222222] bg-[#0A0A0A] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-1 min-w-[240px] max-w-md">
          <div className="relative flex-1">
            <Search
              className="w-3.5 h-3.5 text-[#555555] absolute left-3 top-1/2 -translate-y-1/2"
              strokeWidth={1.5}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by name or metadata..."
              className="w-full border border-[#222222] bg-[#000000] pl-8 pr-3 py-1.5 text-xs text-[#EDEDED] placeholder-[#555555] focus:border-[#333333] focus:outline-none"
            />
          </div>
          <span className="tabular-metric text-[11px] text-[#888888] whitespace-nowrap">
            {identities.length} IDENTITIES · {totalEmbeddings} EMBEDDINGS
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            setSampleTarget(null);
            setModalOpen(true);
          }}
          className="flex items-center gap-1.5 bg-[#FFFFFF] text-[#000000] px-3.5 py-1.5 text-xs font-medium hover:bg-[#EDEDED] cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>Enroll Identity</span>
        </button>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-4">
        {error && (
          <div className="mb-4 border border-[#F43F5E] bg-[rgba(244,63,94,0.12)] px-3 py-2 text-xs text-[#F43F5E]">
            {error}
          </div>
        )}

        {loading && identities.length === 0 ? (
          <div className="border border-[#222222] bg-[#0A0A0A] p-12 text-center">
            <p className="tabular-metric text-xs text-[#888888]">LOADING REGISTRY...</p>
          </div>
        ) : identities.length === 0 ? (
          <div className="border border-[#222222] bg-[#0A0A0A] p-12 text-center max-w-lg mx-auto mt-10">
            <div className="w-10 h-10 border border-[#222222] bg-[#000000] flex items-center justify-center mx-auto mb-3">
              <UserCheck className="w-4 h-4 text-[#888888]" strokeWidth={1.5} />
            </div>
            <p className="text-sm font-medium text-[#EDEDED] mb-1">
              No Enrolled Identities
            </p>
            <p className="text-xs text-[#888888] mb-4">
              Enroll people via photo upload or live camera capture to enable cosine similarity matching.
            </p>
            <button
              type="button"
              onClick={() => {
                setSampleTarget(null);
                setModalOpen(true);
              }}
              className="bg-[#FFFFFF] text-[#000000] px-4 py-1.5 text-xs font-medium hover:bg-[#EDEDED] cursor-pointer"
            >
              Enroll First Face
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {identities.map((person) => {
              const thumb = resolveMediaUrl(person.thumbnail_url);
              const isConfirming = confirmDeleteId === person.id;
              return (
                <div
                  key={person.id}
                  className="border border-[#222222] bg-[#0A0A0A] p-3.5 flex flex-col justify-between gap-3 hover:border-[#333333] transition-colors"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-14 h-14 shrink-0 border border-[#222222] bg-[#000000] overflow-hidden">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={person.name}
                          className="w-full h-full object-cover"
                        />
                      ) : null}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-medium text-[#EDEDED] truncate">
                        {person.name}
                      </h3>
                      <p className="text-xs text-[#888888] truncate mt-0.5">
                        {person.metadata || "No metadata"}
                      </p>
                      <div className="mt-2 inline-block border border-[#222222] bg-[#000000] px-1.5 py-0.5 tabular-metric text-[10px] text-[#888888]">
                        {person.embedding_count}{" "}
                        {person.embedding_count === 1 ? "EMBEDDING" : "EMBEDDINGS"}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2.5 border-t border-[#222222] flex items-center justify-between gap-2">
                    <span className="tabular-metric text-[10px] text-[#555555]">
                      {new Date(person.created_at).toLocaleDateString()}
                    </span>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSampleTarget(person);
                          setModalOpen(true);
                        }}
                        className="border border-[#222222] bg-[#000000] px-2 py-1 text-[11px] text-[#EDEDED] hover:border-[#333333] cursor-pointer"
                      >
                        + Sample
                      </button>

                      {isConfirming ? (
                        <button
                          type="button"
                          onClick={() => handleDelete(person.id)}
                          className="border border-[#F43F5E] bg-[rgba(244,63,94,0.12)] px-2 py-1 text-[11px] text-[#F43F5E] cursor-pointer"
                        >
                          Confirm
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(person.id)}
                          className="border border-[#222222] bg-[#000000] p-1 text-[#888888] hover:text-[#F43F5E] hover:border-[#333333] cursor-pointer"
                          title="Delete identity"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <EnrollModal
        open={modalOpen}
        existingIdentity={sampleTarget}
        onClose={() => setModalOpen(false)}
        onEnrolled={async () => {
          await load();
          await refreshHealth();
        }}
      />
    </div>
  );
}

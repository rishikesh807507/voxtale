import { useEffect, useState } from 'react';
import { Sliders, Trash2, Wand2 } from 'lucide-react';
import { api } from '../services/api';
import type { GenerationConfig, NarratorProfile } from '../types';
import { ATMOSPHERE_OPTIONS, CONTENT_FORMAT_OPTIONS } from '../utils/constants';
import { useToast } from '../components/Toast';

interface ProfilesPageProps {
  onApplyProfile: (config: GenerationConfig) => void;
}

export function ProfilesPage({ onApplyProfile }: ProfilesPageProps) {
  const toast = useToast();
  const [profiles, setProfiles] = useState<NarratorProfile[]>([]);
  const [loading, setLoading] = useState(true);

  const load = () => {
    api
      .listProfiles()
      .then((r) => setProfiles(r.profiles))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const handleDelete = async (id: string) => {
    try {
      await api.deleteProfile(id);
      setProfiles((prev) => prev.filter((p) => p.id !== id));
      toast.show('Profile deleted.', 'info');
    } catch {
      toast.show('Could not delete profile.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111312] dark:text-white">
          Narrator Profiles
        </h1>
        <p className="mt-1 text-sm text-[#5C625E] dark:text-[#9FA7A2]">
          Reuse your favorite combinations of edition format, atmosphere, voice, speed, and ambience.
        </p>
      </div>

      {loading ? (
        <div className="h-32 rounded-2xl bg-[#EFEFED] dark:bg-[#1A1F1C] animate-pulse" />
      ) : profiles.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D3D6D0] dark:border-[#2E3630] bg-white/60 dark:bg-[#151916]/60 p-12 text-center">
          <Sliders className="w-8 h-8 mx-auto text-[#8A908C] mb-3" />
          <p className="text-sm font-medium text-[#111312] dark:text-white">No saved narrator profiles yet.</p>
          <p className="text-xs text-[#6B716D] mt-1">
            Configure a voice in Step 4 of Create Audiobook and click "Save Profile".
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {profiles.map((p) => {
            const fmt = CONTENT_FORMAT_OPTIONS.find((f) => f.id === p.config.content_format)?.label || p.config.content_format;
            const atm = ATMOSPHERE_OPTIONS.find((a) => a.id === p.config.narration_atmosphere)?.label || p.config.narration_atmosphere;
            return (
              <div
                key={p.id}
                className="rounded-2xl border border-[#E5E6E2] dark:border-[#252B27] bg-white dark:bg-[#151916] p-5 shadow-card space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-[#111312] dark:text-white">{p.name}</h3>
                    <p className="text-xs text-[#6B716D] dark:text-[#959E98] mt-0.5">
                      {fmt} · {atm} · {p.config.speaking_speed}x
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(p.id)}
                    className="p-1.5 text-[#8A908C] hover:text-[#B9382C]"
                    aria-label="Delete profile"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => onApplyProfile(p.config)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#163026] hover:bg-[#1F4234] text-white text-xs font-medium"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  Use in Narration Studio
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

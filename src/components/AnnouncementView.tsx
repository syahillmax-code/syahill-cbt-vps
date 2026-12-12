import React, { useState } from 'react';
import { Megaphone, Plus, Trash2 } from 'lucide-react';
import type { Announcement, CbtDatabase } from '../types';
import { isSystemProtectorAnnouncement } from '../utils/examProtector';
import { formatIndonesianDateTime } from '../utils/mathAndText';

interface AnnouncementViewProps {
  db: CbtDatabase;
  authorName: string;
  onCreateAnnouncement: (payload: Omit<Announcement, 'id' | 'createdAt'>) => Promise<void>;
  onDeleteAnnouncement: (id: string) => Promise<void>;
}

export const AnnouncementView: React.FC<AnnouncementViewProps> = ({
  db,
  authorName,
  onCreateAnnouncement,
  onDeleteAnnouncement,
}) => {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [targetClass, setTargetClass] = useState('ALL');
  const [priority, setPriority] = useState<'info' | 'important' | 'urgent'>('info');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    await onCreateAnnouncement({
      title: title.trim(),
      content: content.trim(),
      targetClass,
      priority,
      author: authorName,
    });
    setTitle('');
    setContent('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Form */}
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-5 cbt-surface rounded-2xl p-5 space-y-4 h-fit"
      >
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center">
            <Megaphone className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">Buat Pengumuman Baru</h2>
            <p className="text-[11px] text-slate-500">Tampil langsung di Portal Siswa</p>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Judul</label>
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Contoh: Jadwal Susulan UTS Semester Gasal"
            className="w-full px-3.5 py-2.5 rounded-xl cbt-inset text-sm"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Target Kelas</label>
            <select
              value={targetClass}
              onChange={(e) => setTargetClass(e.target.value)}
              className="w-full px-3 py-2 rounded-xl cbt-inset text-xs font-medium"
            >
              <option value="ALL">Semua Kelas</option>
              {db.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Prioritas</label>
            <select
              value={priority}
              onChange={(e) =>
                setPriority(e.target.value as 'info' | 'important' | 'urgent')
              }
              className="w-full px-3 py-2 rounded-xl cbt-inset text-xs font-medium"
            >
              <option value="info">Informasi</option>
              <option value="important">Penting</option>
              <option value="urgent">Mendesak</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Isi Pengumuman</label>
          <textarea
            required
            rows={4}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Tuliskan instruksi atau pemberitahuan resmi..."
            className="w-full p-3.5 rounded-xl cbt-inset text-sm"
          />
        </div>

        <button
          type="submit"
          className="w-full py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Publikasikan Pengumuman</span>
        </button>
      </form>

      {/* Feed */}
      <div className="lg:col-span-7 space-y-4">
        {db.announcements
          .filter((ann) => !isSystemProtectorAnnouncement(ann))
          .map((ann) => {
          const targetName =
            ann.targetClass === 'ALL'
              ? 'Semua Kelas'
              : db.classes.find((c) => c.id === ann.targetClass)?.name || ann.targetClass;
          return (
            <div key={ann.id} className="cbt-surface rounded-2xl p-5 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span
                      className={`font-bold uppercase ${
                        ann.priority === 'urgent'
                          ? 'text-rose-600'
                          : ann.priority === 'important'
                            ? 'text-amber-600'
                            : 'text-blue-600'
                      }`}
                    >
                      {ann.priority === 'urgent'
                        ? 'Mendesak'
                        : ann.priority === 'important'
                          ? 'Penting'
                          : 'Informasi'}
                    </span>
                    <span>·</span>
                    <span>{targetName}</span>
                    <span>·</span>
                    <span>{formatIndonesianDateTime(ann.createdAt)}</span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 mt-1">{ann.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteAnnouncement(ann.id)}
                  className="p-2 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">{ann.content}</p>
              <div className="text-xs text-slate-400">Oleh: {ann.author}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

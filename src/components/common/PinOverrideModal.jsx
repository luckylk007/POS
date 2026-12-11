import React, { useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export default function PinOverrideModal({
  isOpen,
  title = 'Admin PIN Override Required',
  message = 'Enter an Admin PIN to authorize this restricted action.',
  onCancel,
  onSuccess,
}) {
  const { verifyAdminPin } = useApp();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (verifyAdminPin(pin)) {
      setPin('');
      setError('');
      onSuccess();
    } else {
      setError('Invalid Admin PIN. Please verify with the store owner.');
    }
  };

  return (
    <div className="animate-backdrop fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="animate-modal-pop w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-amber-600 font-semibold">
            <ShieldAlert className="h-5 w-5" />
            <span>{title}</span>
          </div>
          <button
            onClick={() => {
              setPin('');
              setError('');
              onCancel();
            }}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mb-4 text-sm text-slate-600">{message}</p>

        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(e) => {
              setPin(e.target.value);
              setError('');
            }}
            placeholder="Enter Admin PIN"
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-center text-lg tracking-widest focus:border-indigo-500 focus:outline-none"
            autoFocus
          />
          {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setPin('');
                setError('');
                onCancel();
              }}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              Authorize
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

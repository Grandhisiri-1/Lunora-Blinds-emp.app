"use client";

import { useState, useEffect } from "react";

export const DEFAULT_BLIND_TYPES = ["Roller", "Zebra", "Roman", "Cellular", "Wood"];

export const DEFAULT_BUSINESS_SETTINGS = {
  sizeThreshold: 70,
  largeBlindSurcharge: 50,
  motorBaseCharge: 100,
  standardMarkup: 40, // 40%
  markupType: 'percent',
  ignoreRows: 1,
  customTerms: [
    "Free Installation",
    "80% payment due before production",
    "Remaining due before installation",
    "Manufacturing/Installation takes 4-5 weeks"
  ],
  blindTypes: DEFAULT_BLIND_TYPES,
  excelMap: {
    location: 1,
    width: 2,
    height: 3,
    mountType: 4,
    colorCode: 5,
    mechanism: 6,
    blindType: 7,
    notes: 8
  }
};

export default function SettingsPage() {
  const [settings, setSettings] = useState(DEFAULT_BUSINESS_SETTINGS);
  const [isSaved, setIsSaved] = useState(false);
  const [isInitialized, setIsInitialized] = useState(false);
  const [isSavingCloud, setIsSavingCloud] = useState(false);
  const [cloudError, setCloudError] = useState(null);
  const [newBlindType, setNewBlindType] = useState("");

  useEffect(() => {
    // 1. Load from localStorage first (for quick initialization)
    const stored = localStorage.getItem("lunora_business_settings");
    if (stored) {
      setSettings(JSON.parse(stored));
    }

    // 2. Fetch fresh settings from the cloud (Google Sheets)
    fetch(`/api/settings?t=${Date.now()}`)
      .then(res => res.json())
      .then(data => {
        if (data.settings) {
          setSettings(data.settings);
          localStorage.setItem("lunora_business_settings", JSON.stringify(data.settings));
        }
        setIsInitialized(true);
      })
      .catch(err => {
        console.error("Error loading settings from cloud:", err);
        setIsInitialized(true);
      });
  }, []);

  // Save to localStorage whenever local state changes
  useEffect(() => {
    if (isInitialized) {
      localStorage.setItem("lunora_business_settings", JSON.stringify(settings));
    }
  }, [settings, isInitialized]);

  const handleSaveToCloud = async () => {
    setIsSavingCloud(true);
    setCloudError(null);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings })
      });
      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || 'Failed to save settings');
      }
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 3000);
    } catch (err) {
      setCloudError(err.message);
    } finally {
      setIsSavingCloud(false);
    }
  };

  const handleChange = (key, value) => {
    setSettings(prev => ({ ...prev, [key]: value }));
    setIsSaved(false);
  };

  const blindTypes = settings.blindTypes || DEFAULT_BLIND_TYPES;

  const handleAddBlindType = (e) => {
    e.preventDefault();
    const trimmed = newBlindType.trim();
    if (!trimmed || blindTypes.includes(trimmed)) return;
    setSettings(prev => ({ ...prev, blindTypes: [...(prev.blindTypes || DEFAULT_BLIND_TYPES), trimmed] }));
    setNewBlindType("");
    setIsSaved(false);
  };

  const handleRemoveBlindType = (typeToRemove) => {
    setSettings(prev => ({
      ...prev,
      blindTypes: (prev.blindTypes || DEFAULT_BLIND_TYPES).filter(t => t !== typeToRemove)
    }));
    setIsSaved(false);
  };

  const handleTermChange = (index, value) => {
    const newTerms = [...settings.customTerms];
    newTerms[index] = value;
    setSettings(prev => ({ ...prev, customTerms: newTerms }));
    setIsSaved(false);
  };

  const handleAddTerm = () => {
    setSettings(prev => ({ ...prev, customTerms: [...prev.customTerms, ""] }));
    setIsSaved(false);
  };

  const handleRemoveTerm = (index) => {
    const newTerms = settings.customTerms.filter((_, i) => i !== index);
    setSettings(prev => ({ ...prev, customTerms: newTerms }));
    setIsSaved(false);
  };

  const handleMoveTermUp = (index) => {
    if (index === 0) return;
    const newTerms = [...settings.customTerms];
    [newTerms[index - 1], newTerms[index]] = [newTerms[index], newTerms[index - 1]];
    setSettings(prev => ({ ...prev, customTerms: newTerms }));
    setIsSaved(false);
  };

  const handleMoveTermDown = (index) => {
    if (index === settings.customTerms.length - 1) return;
    const newTerms = [...settings.customTerms];
    [newTerms[index + 1], newTerms[index]] = [newTerms[index], newTerms[index + 1]];
    setSettings(prev => ({ ...prev, customTerms: newTerms }));
    setIsSaved(false);
  };

  // Removed handleSave since we now auto-save

  return (
    <main className="container" style={{ paddingTop: '2rem' }}>
      <h1 style={{ color: 'var(--primary-gold)', marginBottom: '0.5rem' }}>Business Settings</h1>
      <p style={{ opacity: 0.7, marginBottom: '2rem' }}>Configure blind types and quote terms.</p>

      <div className="glass-panel" style={{ marginBottom: '2rem' }}>
        <h2 style={{ marginBottom: '1.5rem' }}>Manage Blind Types</h2>
        <p style={{ opacity: 0.7, marginBottom: '1rem', fontSize: '0.9rem' }}>
          Add or remove blind types available in the order form dropdown.
        </p>

        <form className="add-form" onSubmit={handleAddBlindType} style={{ display: 'flex', gap: '1rem', marginBottom: '1.5rem' }}>
          <input 
            type="text" 
            value={newBlindType}
            onChange={e => setNewBlindType(e.target.value)}
            placeholder="New blind type..." 
            style={{ flex: 1 }}
          />
          <button type="submit" style={{ flexShrink: 0 }}>Add</button>
        </form>

        <div className="item-list">
          {blindTypes.map(type => (
            <div className="list-item" key={type}>
              <span>{type}</span>
              <button 
                className="delete-btn" 
                onClick={() => handleRemoveBlindType(type)}
                title="Remove"
              >
                ✕
              </button>
            </div>
          ))}
          {blindTypes.length === 0 && (
            <p style={{ textAlign: 'center', opacity: 0.5, marginTop: '1rem' }}>No blind types available.</p>
          )}
        </div>
      </div>

      <div className="glass-panel" style={{ marginBottom: '2rem' }}>
        <h2 style={{ marginBottom: '1.5rem' }}>Quote Footer Terms</h2>
        <p style={{ opacity: 0.7, marginBottom: '1rem', fontSize: '0.9rem' }}>These will appear as bullet points on the professional PDF.</p>
        
        {settings.customTerms.map((term, i) => (
          <div className="form-group" key={i} style={{ marginBottom: '1rem', display: 'flex', gap: '1rem', alignItems: 'center' }}>
            <div style={{ flex: 1 }}>
              <input 
                type="text" 
                value={term} 
                onChange={e => handleTermChange(i, e.target.value)}
                style={{ fontSize: '1.1rem', padding: '1.2rem 1rem' }}
                placeholder={`Term ${i + 1}`}
              />
            </div>
            <div style={{ display: 'flex', gap: '0.25rem' }}>
              <button 
                onClick={() => handleMoveTermUp(i)}
                disabled={i === 0}
                style={{ width: '40px', height: '40px', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderRadius: '6px', background: 'var(--input-bg)', border: '1px solid var(--glass-border)', color: 'white', fontSize: '1.2rem', opacity: i === 0 ? 0.3 : 1 }}
                title="Move Up"
              >
                ↑
              </button>
              <button 
                onClick={() => handleMoveTermDown(i)}
                disabled={i === settings.customTerms.length - 1}
                style={{ width: '40px', height: '40px', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderRadius: '6px', background: 'var(--input-bg)', border: '1px solid var(--glass-border)', color: 'white', fontSize: '1.2rem', opacity: i === settings.customTerms.length - 1 ? 0.3 : 1 }}
                title="Move Down"
              >
                ↓
              </button>
            </div>
            <button 
              onClick={() => handleRemoveTerm(i)}
              style={{ width: '40px', height: '40px', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderRadius: '50%', background: 'transparent', border: '1px solid var(--error)', color: 'var(--error)', fontSize: '1.2rem' }}
              title="Remove Term"
            >
              ✕
            </button>
          </div>
        ))}
        <button onClick={handleAddTerm} style={{ background: 'transparent', border: '1px solid var(--primary-gold)', color: 'var(--primary-gold)' }}>
          + Add Term
        </button>
      </div>

      <div className="glass-panel" style={{ marginBottom: '2rem' }}>
        <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem' }}>
          <button 
            onClick={handleSaveToCloud} 
            disabled={isSavingCloud}
            style={{ 
              backgroundColor: 'var(--primary-gold)', 
              color: 'var(--bg-main)', 
              fontWeight: 'bold', 
              fontSize: '1.1rem', 
              padding: '0.8rem 2.2rem', 
              borderRadius: '6px', 
              border: 'none',
              cursor: 'pointer',
              opacity: isSavingCloud ? 0.7 : 1,
              transition: 'all 0.2s ease',
              boxShadow: '0 4px 15px rgba(212, 175, 55, 0.3)'
            }}
          >
            {isSavingCloud ? 'Saving to Cloud...' : 'Save to Cloud & Sync'}
          </button>
          
          {isSaved && (
            <p style={{ color: 'var(--success)', fontWeight: 'bold', margin: 0 }}>
              ✓ Settings saved & synced to Google Sheets successfully!
            </p>
          )}
          {cloudError && (
            <p style={{ color: 'var(--error)', fontWeight: 'bold', margin: 0 }}>
              ✗ Error: {cloudError}
            </p>
          )}
        </div>
      </div>
    </main>
  );
}

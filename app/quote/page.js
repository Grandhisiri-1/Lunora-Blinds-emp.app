"use client";

import { useState, useEffect, useRef } from "react";
import { useReactToPrint } from "react-to-print";
import { DEFAULT_BUSINESS_SETTINGS } from "../settings/page";

/** Parse money-like strings from inputs or Google Sheets paste ($1,200.50 → 1200.50). */
function parseMoney(value) {
  if (value === null || value === undefined) return 0;
  const cleaned = String(value).trim().replace(/[$,\s]/g, "");
  if (cleaned === "" || cleaned === "-" || cleaned === ".") return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

/** Split a Sheets column paste into ordered price numbers (one cell per line). */
function parsePastedPrices(raw) {
  if (!raw || !String(raw).trim()) return [];
  return String(raw)
    .trim()
    .split(/\r\n|\n|\r/)
    .map((line) => line.split("\t")[0].trim()) // multi-column paste → first cell
    .filter((cell) => cell !== "")
    .map(parseMoney);
}

export default function QuotePage() {
  const [settings, setSettings] = useState(DEFAULT_BUSINESS_SETTINGS);
  
  // Customer selection
  const [existingCustomers, setExistingCustomers] = useState([]);
  const [customerName, setCustomerName] = useState("");
  const [blindsList, setBlindsList] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSavingQuote, setIsSavingQuote] = useState(false);
  const [saveQuoteMessage, setSaveQuoteMessage] = useState(null);

  // Pricing State — single manually entered price per blind (maps blind id -> price)
  const [prices, setPrices] = useState({});
  const [showPastePrices, setShowPastePrices] = useState(false);
  const [pastePricesText, setPastePricesText] = useState("");
  const [pastePricesMessage, setPastePricesMessage] = useState(null);

  // Global Extras
  const [extras, setExtras] = useState([{ name: "", price: 0 }]);

  // Optional Discount — only shown on quote when amount > 0
  // type: 'fixed' (dollar amount) | 'percent' (percentage of blinds subtotal + extras)
  const [discountType, setDiscountType] = useState("fixed");
  const [discountAmount, setDiscountAmount] = useState("");
  const [discountDescription, setDiscountDescription] = useState("");

  const printRef = useRef(null);
  const triggerPrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `Quote_${customerName}`,
  });

  useEffect(() => {
    // Load Settings
    const storedSettings = localStorage.getItem("lunora_business_settings");
    if (storedSettings) setSettings(JSON.parse(storedSettings));
    
    // Fresh Settings from Sheets
    fetch(`/api/settings?t=${Date.now()}`)
      .then(res => res.json())
      .then(data => {
        if (data.settings) {
          setSettings(data.settings);
          localStorage.setItem("lunora_business_settings", JSON.stringify(data.settings));
        }
      })
      .catch(console.error);

    // Load Customers
    fetch(`/api/sheets?t=${Date.now()}`)
      .then(res => res.json())
      .then(data => {
        if (data.customers) setExistingCustomers(data.customers);
      })
      .catch(console.error);
  }, []);



  // Fetch Blinds when customer selected
  useEffect(() => {
    if (customerName && existingCustomers.includes(customerName)) {
      setIsLoading(true);
      // Reset discount, extras, and paste UI when switching customers
      // (leftover extras from a prior quote inflated totals)
      setDiscountType("fixed");
      setDiscountAmount("");
      setDiscountDescription("");
      setExtras([{ name: "", price: 0 }]);
      setShowPastePrices(false);
      setPastePricesText("");
      setPastePricesMessage(null);
      
      // 1. First, try to fetch an existing QUOTE
      fetch(`/api/quotes?customer=${encodeURIComponent(customerName)}&t=${Date.now()}`)
        .then(res => res.json())
        .then(quoteData => {
          if (quoteData.blinds) {
            // Quote exists! Load blinds and pricing.
            setBlindsList(quoteData.blinds);
            const newPrices = {};
            quoteData.blinds.forEach(b => {
              newPrices[b.id] = quoteData.prices?.[b.id] ?? 0;
            });
            setPrices(newPrices);
            setIsLoading(false);
          } else {
            // 2. No Quote exists, fetch from Orders master sheet
            fetch(`/api/sheets?customer=${encodeURIComponent(customerName)}&t=${Date.now()}`)
              .then(res => res.json())
              .then(data => {
                if (data.blinds) {
                  setBlindsList(data.blinds);
                  const newPrices = {};
                  data.blinds.forEach(b => {
                    newPrices[b.id] = 0;
                  });
                  setPrices(newPrices);
                }
              })
              .finally(() => setIsLoading(false));
          }
        })
        .catch(err => {
          console.error(err);
          setIsLoading(false);
        });
    }
  }, [customerName, existingCustomers]);

  const handlePriceUpdate = (id, value) => {
    setPrices(prev => ({
      ...prev,
      [id]: value === "" ? 0 : Number(value)
    }));
  };

  const applyPastedPrices = () => {
    const parsed = parsePastedPrices(pastePricesText);
    if (parsed.length === 0) {
      setPastePricesMessage({ type: "error", text: "No prices found. Paste a column of numbers from Google Sheets." });
      return;
    }

    const newPrices = { ...prices };
    const count = Math.min(parsed.length, blindsList.length);
    for (let i = 0; i < count; i++) {
      newPrices[blindsList[i].id] = parsed[i];
    }
    setPrices(newPrices);

    if (parsed.length > blindsList.length) {
      setPastePricesMessage({
        type: "success",
        text: `Applied first ${blindsList.length} of ${parsed.length} pasted prices (extra rows ignored).`,
      });
    } else if (parsed.length < blindsList.length) {
      setPastePricesMessage({
        type: "success",
        text: `Applied ${parsed.length} prices. ${blindsList.length - parsed.length} blind(s) left unchanged.`,
      });
    } else {
      setPastePricesMessage({
        type: "success",
        text: `Applied ${count} prices to all blinds.`,
      });
    }
  };

  const calculateBlindPrice = (blind) => {
    return Number(prices[blind.id]) || 0;
  };

  /** Extras that affect totals — must have a price; unnamed still count if priced. */
  const getActiveExtras = () =>
    extras.filter((ex) => (Number(ex.price) || 0) > 0);

  const getSubtotal = () => {
    return blindsList.reduce((acc, blind) => acc + calculateBlindPrice(blind), 0);
  };

  const getExtrasTotal = () => {
    return getActiveExtras().reduce((acc, ex) => acc + (Number(ex.price) || 0), 0);
  };

  const hasDiscount = () => {
    const amount = Number(discountAmount);
    return !isNaN(amount) && amount > 0;
  };

  const getDiscountAmount = () => {
    if (!hasDiscount()) return 0;
    const amount = Number(discountAmount) || 0;
    const preDiscount = getSubtotal() + getExtrasTotal();
    if (discountType === "percent") {
      // % of (blinds subtotal + extras), capped at the pre-discount total
      return Math.min(preDiscount, preDiscount * (amount / 100));
    }
    // fixed dollar amount — never exceed the pre-discount total
    return Math.min(preDiscount, amount);
  };

  // Total = blinds + extras − discount (no tax)
  const getTotal = () => getSubtotal() + getExtrasTotal() - getDiscountAmount();

  const handleGeneratePDF = async () => {
    if (!customerName) {
      alert("Please select or enter a customer name.");
      return;
    }
    
    // Auto-save first
    setIsSavingQuote(true);
    setSaveQuoteMessage({ type: 'success', text: 'Auto-saving to Google Sheets...' });
    
    try {
      const payload = {
        customerName,
        subtotal: getSubtotal(),
        extrasTotal: getExtrasTotal(),
        discount: hasDiscount() ? {
          type: discountType,
          amount: Number(discountAmount) || 0,
          description: discountDescription.trim() || "",
          applied: getDiscountAmount(),
        } : null,
        grandTotal: getTotal(),
        blinds: blindsList.map(b => ({
          ...b,
          price: calculateBlindPrice(b)
        }))
      };

      const res = await fetch('/api/quotes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!res.ok) throw new Error('Failed to save to Google Sheets');
      
      setSaveQuoteMessage(null); // Clear message
      
      // Trigger PDF Print window immediately after successful save!
      triggerPrint();
      
    } catch (err) {
      setSaveQuoteMessage({ type: 'error', text: err.message });
    } finally {
      setIsSavingQuote(false);
    }
  };

  return (
    <main className="container" style={{ paddingTop: '2rem' }}>
      <div className="no-print">
        <h1 style={{ color: 'var(--primary-gold)', marginBottom: '0.5rem' }}>Quote Generator</h1>
        <p style={{ opacity: 0.7, marginBottom: '2rem' }}>Select a customer, enter prices, and generate a PDF.</p>

        {/* CUSTOMER SELECTION */}
        <div className="glass-panel" style={{ marginBottom: '2rem' }}>
          <h2 style={{ marginBottom: '1rem' }}>1. Select Customer</h2>
          
          <div>
            <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 'bold' }}>Select from Master Sheet</label>
            <select 
              value={customerName}
              onChange={e => setCustomerName(e.target.value)}
              style={{ width: '100%' }}
            >
              <option value="">-- Select a Customer --</option>
              {existingCustomers.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            {isLoading && <p style={{color: 'var(--primary-gold)', fontSize: '0.85rem', marginTop: '0.5rem'}}>Loading blinds...</p>}
          </div>
        </div>

        {blindsList.length > 0 && (
          <>
            {/* PRICING TABLE */}
            <div className="glass-panel" style={{ marginBottom: '2rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
                <h2 style={{ margin: 0 }}>2. Enter Prices</h2>
                <button
                  type="button"
                  onClick={() => {
                    setShowPastePrices((v) => !v);
                    setPastePricesMessage(null);
                  }}
                  style={{ background: 'transparent', border: '1px solid var(--primary-gold)', color: 'var(--primary-gold)', padding: '0.5rem 1rem', fontSize: '0.9rem' }}
                >
                  {showPastePrices ? 'Hide Paste' : 'Paste from Sheet'}
                </button>
              </div>

              {showPastePrices && (
                <div style={{ marginBottom: '1.25rem', padding: '1rem', background: 'rgba(255,255,255,0.04)', borderRadius: '8px', border: '1px solid var(--glass-border)' }}>
                  <p style={{ fontSize: '0.85rem', opacity: 0.75, marginBottom: '0.75rem' }}>
                    Copy a column of prices from Google Sheets (one price per blind, top to bottom in the same order as the table), then paste below and apply.
                  </p>
                  <textarea
                    value={pastePricesText}
                    onChange={(e) => setPastePricesText(e.target.value)}
                    placeholder={"1200\n850\n9300\n…"}
                    style={{
                      width: '100%',
                      minHeight: '120px',
                      padding: '0.75rem',
                      backgroundColor: 'var(--input-bg)',
                      border: '1px solid var(--glass-border)',
                      borderRadius: '6px',
                      color: 'white',
                      fontFamily: 'ui-monospace, monospace',
                      fontSize: '0.95rem',
                      resize: 'vertical',
                      marginBottom: '0.75rem'
                    }}
                  />
                  <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
                    <button type="button" onClick={applyPastedPrices} style={{ padding: '0.6rem 1.2rem' }}>
                      Apply Prices
                    </button>
                    <button
                      type="button"
                      onClick={() => { setPastePricesText(""); setPastePricesMessage(null); }}
                      style={{ background: 'transparent', border: '1px solid var(--glass-border)', color: 'inherit', padding: '0.6rem 1.2rem' }}
                    >
                      Clear
                    </button>
                    <span style={{ fontSize: '0.8rem', opacity: 0.6 }}>
                      {blindsList.length} blind{blindsList.length === 1 ? '' : 's'} in order
                    </span>
                  </div>
                  {pastePricesMessage && (
                    <div className={`message ${pastePricesMessage.type}`} style={{ marginTop: '0.75rem', marginBottom: 0 }}>
                      {pastePricesMessage.text}
                    </div>
                  )}
                </div>
              )}

              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--primary-gold)', color: 'var(--primary-gold)' }}>
                      <th style={{ padding: '0.5rem', width: '2.5rem' }}>#</th>
                      <th style={{ padding: '0.5rem' }}>Location</th>
                      <th style={{ padding: '0.5rem' }}>Dims (W x H)</th>
                      <th style={{ padding: '0.5rem' }}>Type</th>
                      <th style={{ padding: '0.5rem', borderLeft: '1px solid rgba(255,255,255,0.2)', minWidth: '150px' }}>Price ($)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {blindsList.map((blind, index) => (
                      <tr key={blind.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
                        <td style={{ padding: '0.5rem', opacity: 0.5 }}>{index + 1}</td>
                        <td style={{ padding: '0.5rem', textTransform: 'capitalize' }}>{blind.location}</td>
                        <td style={{ padding: '0.5rem' }}>{blind.width}" x {blind.height}"</td>
                        <td style={{ padding: '0.5rem', textTransform: 'capitalize', fontSize: '0.8rem' }}>
                          {blind.blindType} <br/><span style={{opacity: 0.7}}>({blind.mechanism})</span>
                        </td>
                        <td style={{ padding: '0.5rem', borderLeft: '1px solid rgba(255,255,255,0.2)' }}>
                          <input 
                            type="number"
                            step="0.01"
                            min="0"
                            style={{ width: '120px', padding: '0.4rem' }}
                            placeholder="0.00"
                            value={prices[blind.id] || ''}
                            onChange={(e) => handlePriceUpdate(blind.id, e.target.value)}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* EXTRAS */}
            <div className="glass-panel" style={{ marginBottom: '2rem' }}>
              <h2 style={{ marginBottom: '1rem' }}>3. Global Extras</h2>
              {extras.map((ex, i) => (
                <div key={i} className="extras-row" style={{ marginBottom: '1rem' }}>
                  <input 
                    type="text" 
                    placeholder="e.g. Solar Panel, Smart Hub" 
                    value={ex.name}
                    onChange={(e) => {
                      const newExt = [...extras];
                      newExt[i].name = e.target.value;
                      setExtras(newExt);
                    }}
                    style={{ flex: 2, fontSize: '1.1rem', padding: '1.2rem 1rem' }}
                  />
                  <input 
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Price ($)" 
                    value={ex.price || ''}
                    onChange={(e) => {
                      const newExt = [...extras];
                      newExt[i].price = e.target.value === "" ? 0 : Number(e.target.value);
                      setExtras(newExt);
                    }}
                    style={{ flex: 1, fontSize: '1.1rem', padding: '1.2rem 1rem' }}
                  />
                  <button 
                    onClick={() => setExtras(extras.filter((_, idx) => idx !== i))} 
                    style={{ width: '40px', height: '40px', padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderRadius: '50%', background: 'transparent', border: '1px solid var(--error)', color: 'var(--error)', fontSize: '1.2rem' }}
                    title="Remove Extra"
                  >
                    ✕
                  </button>
                </div>
              ))}
              <button onClick={() => setExtras([...extras, { name: "", price: 0 }])} style={{ background: 'transparent', border: '1px solid var(--primary-gold)', color: 'var(--primary-gold)' }}>+ Add Extra</button>
            </div>

            {/* DISCOUNT (OPTIONAL) */}
            <div className="glass-panel" style={{ marginBottom: '2rem' }}>
              <h2 style={{ marginBottom: '0.5rem' }}>4. Discount (Optional)</h2>
              <p style={{ fontSize: '0.85rem', opacity: 0.7, marginBottom: '1rem' }}>
                Leave blank if this order has no discount — it will not appear on the quote.
                Fixed $ comes off blinds + extras; percent is taken from blinds + extras (before the discount).
              </p>

              <div className="form-row" style={{ marginBottom: '1rem' }}>
                <div className="form-group">
                  <label>Discount Type</label>
                  <select
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value)}
                  >
                    <option value="fixed">Fixed Amount ($)</option>
                    <option value="percent">Percentage (%)</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>{discountType === "percent" ? "Discount (%)" : "Discount Amount ($)"}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder={discountType === "percent" ? "e.g. 10" : "e.g. 50.00"}
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-group">
                <label>Discount Description (Optional)</label>
                <textarea
                  value={discountDescription}
                  onChange={(e) => setDiscountDescription(e.target.value)}
                  placeholder="e.g. Seasonal promotion, loyalty discount, price match..."
                  style={{
                    width: '100%',
                    padding: '0.75rem',
                    backgroundColor: 'var(--input-bg)',
                    border: '1px solid var(--glass-border)',
                    borderRadius: '6px',
                    color: 'white',
                    fontFamily: 'inherit',
                    minHeight: '80px',
                    resize: 'vertical'
                  }}
                />
              </div>
            </div>

            {/* LIVE SUMMARY */}
            <div className="glass-panel" style={{ marginBottom: '2rem' }}>
              <h2 style={{ marginBottom: '1rem', textAlign: 'right' }}>Quote Summary</h2>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <div style={{ padding: '1rem', background: 'rgba(255,255,255,0.05)', borderRadius: '8px', minWidth: '250px', textAlign: 'right' }}>
                  <div style={{ fontSize: '1.1rem', marginBottom: '0.5rem' }}>
                    Blinds Subtotal: <strong>${getSubtotal().toFixed(2)}</strong>
                  </div>
                  {getExtrasTotal() > 0 && (
                    <div style={{ fontSize: '1.1rem', marginBottom: '0.5rem' }}>
                      Extras Total: <strong>${getExtrasTotal().toFixed(2)}</strong>
                    </div>
                  )}
                  {hasDiscount() && (
                    <div style={{ fontSize: '1.1rem', marginBottom: '0.5rem', color: '#7dcea0' }}>
                      Discount{discountType === "percent" ? ` (${Number(discountAmount)}%)` : ""}:
                      {" "}
                      <strong>-${getDiscountAmount().toFixed(2)}</strong>
                      {discountDescription.trim() && (
                        <div style={{ fontSize: '0.8rem', opacity: 0.75, marginTop: '0.25rem', fontStyle: 'italic' }}>
                          {discountDescription.trim()}
                        </div>
                      )}
                    </div>
                  )}
                  <div style={{ fontSize: '1.5rem', color: 'var(--primary-gold)', fontWeight: 'bold', marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--glass-border)' }}>
                    Total: ${getTotal().toFixed(2)}
                  </div>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '1rem', marginBottom: '2rem' }}>
              <button onClick={handleGeneratePDF} disabled={isSavingQuote} style={{ flex: 1, fontSize: '1.1rem', padding: '1rem' }}>
                {isSavingQuote ? 'Saving...' : '🖨️ Save & Generate Professional PDF'}
              </button>
            </div>

            {saveQuoteMessage && (
              <div className={`message ${saveQuoteMessage.type}`} style={{ marginBottom: '2rem' }}>
                {saveQuoteMessage.text}
              </div>
            )}
          </>
        )}
      </div>

      {/* --- PRINTABLE QUOTE VIEW --- */}
      {blindsList.length > 0 && (
        <div ref={printRef} className="print-only print-container" style={{ padding: '20px', color: '#000', backgroundColor: '#fff', fontFamily: 'Montserrat, sans-serif' }}>
            
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '2px solid #D4AF37', paddingBottom: '20px', marginBottom: '30px' }}>
              <div>
                <h1 style={{ color: '#000', margin: 0, fontSize: '28px', textTransform: 'uppercase', letterSpacing: '2px' }}>Lunora Blinds</h1>
                <p style={{ margin: '5px 0 0 0', color: '#666' }}>Premium Custom Window Treatments</p>
              </div>
              <div style={{ textAlign: 'right' }}>
                <h2 style={{ margin: 0, color: '#D4AF37' }}>QUOTE</h2>
                <p style={{ margin: '5px 0 0 0', fontWeight: 'bold' }}>Customer: {customerName}</p>
                <p style={{ margin: '5px 0 0 0', color: '#666' }}>Date: {new Date().toLocaleDateString()}</p>
              </div>
            </div>

            {/* Itemized List */}
            <h3 style={{ borderBottom: '1px solid #eee', paddingBottom: '10px', marginBottom: '15px' }}>Itemized Blinds</h3>
            <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '30px', fontSize: '14px' }}>
              <thead>
                <tr style={{ backgroundColor: '#f9f9f9', textAlign: 'left' }}>
                  <th style={{ padding: '10px', borderBottom: '1px solid #ccc' }}>Location</th>
                  <th style={{ padding: '10px', borderBottom: '1px solid #ccc' }}>Details</th>
                  <th style={{ padding: '10px', borderBottom: '1px solid #ccc', textAlign: 'right' }}>Price</th>
                </tr>
              </thead>
              <tbody>
                {blindsList.map(blind => (
                  <tr key={blind.id}>
                    <td style={{ padding: '10px', borderBottom: '1px solid #eee', textTransform: 'capitalize' }}>
                      <strong>{blind.location}</strong>
                    </td>
                    <td style={{ padding: '10px', borderBottom: '1px solid #eee', color: '#555' }}>
                      {blind.blindType} ({blind.mechanism}) - {blind.mountType}
                    </td>
                    <td style={{ padding: '10px', borderBottom: '1px solid #eee', textAlign: 'right', fontWeight: 'bold' }}>
                      ${calculateBlindPrice(blind).toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Extras — show every priced extra (name optional) so PDF matches totals */}
            {getActiveExtras().length > 0 && (
              <>
                <h3 style={{ borderBottom: '1px solid #eee', paddingBottom: '10px', marginBottom: '15px' }}>Additional Extras</h3>
                <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '30px', fontSize: '14px' }}>
                  <tbody>
                    {getActiveExtras().map((ex, i) => (
                      <tr key={i}>
                        <td style={{ padding: '10px', borderBottom: '1px solid #eee' }}>{ex.name.trim() || 'Additional charge'}</td>
                        <td style={{ padding: '10px', borderBottom: '1px solid #eee', textAlign: 'right', fontWeight: 'bold' }}>
                          ${Number(ex.price).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            {/* Totals */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '40px' }}>
              <div style={{ width: '250px', backgroundColor: '#f9f9f9', padding: '20px', borderRadius: '4px', textAlign: 'right' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', color: '#666' }}>
                  <span>Subtotal:</span>
                  <span>${getSubtotal().toFixed(2)}</span>
                </div>
                {getExtrasTotal() > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', color: '#666' }}>
                    <span>Extras:</span>
                    <span>${getExtrasTotal().toFixed(2)}</span>
                  </div>
                )}
                {hasDiscount() && (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: discountDescription.trim() ? '4px' : '10px', color: '#2e7d32' }}>
                      <span>
                        Discount{discountType === "percent" ? ` (${Number(discountAmount)}%)` : ""}:
                      </span>
                      <span>-${getDiscountAmount().toFixed(2)}</span>
                    </div>
                    {discountDescription.trim() && (
                      <div style={{ fontSize: '11px', color: '#666', fontStyle: 'italic', marginBottom: '10px', textAlign: 'left' }}>
                        {discountDescription.trim()}
                      </div>
                    )}
                  </>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '2px solid #D4AF37', paddingTop: '10px', marginTop: '10px', fontSize: '18px', fontWeight: 'bold' }}>
                  <span>Total:</span>
                  <span>${getTotal().toFixed(2)}</span>
                </div>
              </div>
            </div>

            {/* Terms */}
            <div style={{ borderTop: '1px solid #ccc', paddingTop: '20px' }}>
              <h4 style={{ margin: '0 0 10px 0', color: '#666' }}>Terms & Conditions</h4>
              <ul style={{ margin: 0, paddingLeft: '20px', color: '#666', fontSize: '12px' }}>
                {settings.customTerms.filter(t => t.trim() !== "").map((term, i) => (
                  <li key={i} style={{ marginBottom: '5px' }}>{term}</li>
                ))}
              </ul>
            </div>

          </div>
      )}
    </main>
  );
}

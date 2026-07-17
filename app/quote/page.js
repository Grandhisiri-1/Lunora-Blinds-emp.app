"use client";

import { useState, useEffect, useRef } from "react";
import * as XLSX from "xlsx";
import { useReactToPrint } from "react-to-print";
import { DEFAULT_BUSINESS_SETTINGS } from "../settings/page";

export default function QuotePage() {
  const [settings, setSettings] = useState(DEFAULT_BUSINESS_SETTINGS);
  
  // Customer selection
  const [existingCustomers, setExistingCustomers] = useState([]);
  const [customerName, setCustomerName] = useState("");
  const [blindsList, setBlindsList] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSavingQuote, setIsSavingQuote] = useState(false);
  const [saveQuoteMessage, setSaveQuoteMessage] = useState(null);

  // Quote Columns (Options)
  const [quoteColumns, setQuoteColumns] = useState([{ id: 'col_1', name: 'Option 1', blindType: '', mechanism: '' }]);

  // Pricing State (maps blind id to { col_id: { factoryCost, manualUpcharge } })
  const [pricingData, setPricingData] = useState({});

  // Global Extras
  const [extras, setExtras] = useState([{ name: "", price: 0 }]);

  // Optional Discount — only shown on quote when amount > 0
  // type: 'fixed' (dollar amount) | 'percent' (percentage of subtotal+extras)
  const [discountType, setDiscountType] = useState("fixed");
  const [discountAmount, setDiscountAmount] = useState("");
  const [discountDescription, setDiscountDescription] = useState("");

  // Uploaded Excel Data
  const [excelData, setExcelData] = useState([]);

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
      // Reset optional discount when switching customers
      setDiscountType("fixed");
      setDiscountAmount("");
      setDiscountDescription("");
      
      // 1. First, try to fetch an existing QUOTE
      fetch(`/api/quotes?customer=${encodeURIComponent(customerName)}&t=${Date.now()}`)
        .then(res => res.json())
        .then(quoteData => {
          if (quoteData.blinds) {
            // Quote exists! Load blinds and pricing.
            setBlindsList(quoteData.blinds);
            // For backward compatibility or new format
            if (quoteData.quoteColumns) {
               setQuoteColumns(quoteData.quoteColumns);
               setPricingData(quoteData.pricingData);
            } else {
               const defaultCol = { id: 'col_1', name: 'Option 1', blindType: '', mechanism: '' };
               setQuoteColumns([defaultCol]);
               const newPricing = {};
               quoteData.blinds.forEach(b => {
                 newPricing[b.id] = { 
                   col_1: { factoryCost: b.factoryCost || 0, manualUpcharge: b.upcharge || 0 }
                 };
               });
               setPricingData(newPricing);
            }
            setIsLoading(false);
          } else {
            // 2. No Quote exists, fetch from Orders master sheet
            fetch(`/api/sheets?customer=${encodeURIComponent(customerName)}&t=${Date.now()}`)
              .then(res => res.json())
              .then(data => {
                if (data.blinds) {
                  setBlindsList(data.blinds);
                  const defaultCol = { id: 'col_1', name: 'Option 1', blindType: '', mechanism: '' };
                  setQuoteColumns([defaultCol]);
                  const newPricing = {};
                  data.blinds.forEach(b => {
                    newPricing[b.id] = { 
                      col_1: { factoryCost: 0, manualUpcharge: 0 } 
                    };
                  });
                  setPricingData(newPricing);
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

  const handleMeasurementsUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      const bstr = evt.target.result;
      const wb = XLSX.read(bstr, { type: "binary" });
      const wsname = wb.SheetNames[0];
      const ws = wb.Sheets[wsname];
      const data = XLSX.utils.sheet_to_json(ws, { header: 1 });
      
      const map = settings.excelMap || DEFAULT_BUSINESS_SETTINGS.excelMap;
      const parsedBlinds = [];
      const newPricing = {};
      const defaultCol = { id: 'col_1', name: 'Option 1', blindType: '', mechanism: '' };
      setQuoteColumns([defaultCol]);
      
      const startIndex = settings.ignoreRows !== undefined ? settings.ignoreRows : 1;
      for (let i = startIndex; i < data.length; i++) {
        const row = data[i];
        if (!row || row.length === 0) continue;
        
        const blindId = Date.now() + i;
        const blindObj = {
          id: blindId,
          location: row[map.location] || '',
          width: row[map.width] || '',
          height: row[map.height] || '',
          mountType: row[map.mountType] || 'Inside',
          colorCode: row[map.colorCode] || '',
          mechanism: row[map.mechanism] || 'Manual',
          blindType: row[map.blindType] || '',
          notes: row[map.notes] || ''
        };
        parsedBlinds.push(blindObj);
        newPricing[blindId] = { 
          col_1: { factoryCost: 0, manualUpcharge: 0 } 
        };
      }
      
      setBlindsList(parsedBlinds);
      setPricingData(newPricing);
      setDiscountType("fixed");
      setDiscountAmount("");
      setDiscountDescription("");
      
      // Auto-set customer name to the file name
      setCustomerName(file.name.replace(/\.[^/.]+$/, "")); 
    };
    reader.readAsBinaryString(file);
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      const bstr = evt.target.result;
      const wb = XLSX.read(bstr, { type: "binary" });
      const wsname = wb.SheetNames[0];
      const ws = wb.Sheets[wsname];
      const data = XLSX.utils.sheet_to_json(ws, { header: 1 });
      setExcelData(data.filter(row => row.length > 0)); // remove empty rows
    };
    reader.readAsBinaryString(file);
  };

  const handlePriceUpdate = (id, colId, field, value) => {
    setPricingData(prev => ({
      ...prev,
      [id]: { 
        ...prev[id], 
        [colId]: { ...prev[id]?.[colId], [field]: Number(value) } 
      }
    }));
  };

  const getSubtotal = (col) => {
    return blindsList.reduce((acc, blind) => acc + calculateBlindPrice(blind, col), 0);
  };

  const getExtrasTotal = () => {
    return extras.reduce((acc, ex) => acc + (Number(ex.price) || 0), 0);
  };

  const hasDiscount = () => {
    const amount = Number(discountAmount);
    return !isNaN(amount) && amount > 0;
  };

  const getDiscountAmount = (col) => {
    if (!hasDiscount()) return 0;
    const amount = Number(discountAmount) || 0;
    const preDiscount = getSubtotal(col) + getExtrasTotal();
    if (discountType === "percent") {
      return Math.min(preDiscount, preDiscount * (amount / 100));
    }
    // fixed dollar amount — never exceed the pre-discount total
    return Math.min(preDiscount, amount);
  };

  const getTotal = (col) => getSubtotal(col) + getExtrasTotal() - getDiscountAmount(col);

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
        quoteColumns,
        subtotals: quoteColumns.reduce((acc, col) => ({ ...acc, [col.id]: getSubtotal(col) }), {}),
        extrasTotal: getExtrasTotal(),
        discount: hasDiscount() ? {
          type: discountType,
          amount: Number(discountAmount) || 0,
          description: discountDescription.trim() || "",
          applied: quoteColumns.reduce((acc, col) => ({ ...acc, [col.id]: getDiscountAmount(col) }), {}),
        } : null,
        grandTotals: quoteColumns.reduce((acc, col) => ({ ...acc, [col.id]: getTotal(col) }), {}),
        blinds: blindsList.map(b => {
          const blindPricing = { ...b };
          quoteColumns.forEach(col => {
             blindPricing[col.id] = {
               factoryCost: pricingData[b.id]?.[col.id]?.factoryCost || 0,
               upcharge: pricingData[b.id]?.[col.id]?.manualUpcharge || 0,
               finalPrice: calculateBlindPrice(b, col)
             };
          });
          return blindPricing;
        })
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

  const calculateBlindPrice = (blind, col) => {
    const pricing = pricingData[blind.id]?.[col.id] || { factoryCost: 0, manualUpcharge: 0 };
    let base = settings.markupType === 'flat' 
      ? pricing.factoryCost + settings.standardMarkup 
      : pricing.factoryCost * (1 + (settings.standardMarkup / 100));
    base += pricing.manualUpcharge;

    // Surcharge
    const width = parseFloat(blind.width) || 0;
    if (width > settings.sizeThreshold) {
      base += settings.largeBlindSurcharge;
    }

    // Motor
    const mechanismToMatch = blind.mechanism || '';
    if (mechanismToMatch.toLowerCase().includes('motor')) {
      base += Number(settings.motorBaseCharge) || 0;
    }

    return base;
  };

  return (
    <main className="container" style={{ paddingTop: '2rem' }}>
      <div className="no-print">
        <h1 style={{ color: 'var(--primary-gold)', marginBottom: '0.5rem' }}>Quote Generator</h1>
        <p style={{ opacity: 0.7, marginBottom: '2rem' }}>Select a customer, input factory costs, and generate a PDF.</p>

        {/* CUSTOMER SELECTION */}
        <div className="glass-panel" style={{ marginBottom: '2rem' }}>
          <h2 style={{ marginBottom: '1rem' }}>1. Load Customer Measurements</h2>
          
          <div className="quote-options">
            <div style={{ flex: 1 }}>
              <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 'bold' }}>Option A: Select from Master Sheet</label>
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

            <div className="quote-option-divider">
              <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 'bold' }}>Option B: Upload Measurements File (.xlsx/.csv)</label>
              <input type="file" accept=".xlsx, .csv" onChange={handleMeasurementsUpload} />
              <p style={{ fontSize: '0.8rem', opacity: 0.7, marginTop: '0.5rem' }}>
                Instantly parses your offline measurements using the Column Map from settings.
              </p>
            </div>
          </div>
        </div>

        {blindsList.length > 0 && (
          <>
            {/* EXCEL UPLOAD */}
            <div className="glass-panel" style={{ marginBottom: '2rem' }}>
              <h2 style={{ marginBottom: '1rem' }}>2. Upload Factory Quote (Optional)</h2>
              <p style={{ fontSize: '0.85rem', opacity: 0.7, marginBottom: '1rem' }}>
                Upload an Excel (.xlsx) or CSV file from the factory to view costs on screen. You can then copy these costs to the blinds below.
              </p>
              <input type="file" accept=".xlsx, .csv" onChange={handleFileUpload} />
              
              {excelData.length > 0 && (
                <div style={{ marginTop: '1rem', maxHeight: '200px', overflowY: 'auto', fontSize: '0.85rem', background: 'rgba(0,0,0,0.3)', padding: '1rem', borderRadius: '8px' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <tbody>
                      {excelData.map((row, i) => (
                        <tr key={i} style={{ borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
                          {row.map((cell, j) => (
                            <td key={j} style={{ padding: '4px' }}>{cell}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* PRICING TABLE */}
            <div className="glass-panel" style={{ marginBottom: '2rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <h2>3. Input Costs & Calculate</h2>
                <button 
                  onClick={() => {
                    const newId = `col_${Date.now()}`;
                    const newCol = { id: newId, name: `Option ${quoteColumns.length + 1}`, blindType: '', mechanism: '' };
                    setQuoteColumns([...quoteColumns, newCol]);
                    
                    const newPricing = { ...pricingData };
                    blindsList.forEach(b => {
                      newPricing[b.id] = { 
                        ...newPricing[b.id], 
                        [newId]: { factoryCost: 0, manualUpcharge: 0 } 
                      };
                    });
                    setPricingData(newPricing);
                  }}
                  style={{ background: 'transparent', border: '1px solid var(--primary-gold)', color: 'var(--primary-gold)' }}
                >
                  + Add Quote Column
                </button>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--primary-gold)', color: 'var(--primary-gold)' }}>
                      <th style={{ padding: '0.5rem' }}>Location</th>
                      <th style={{ padding: '0.5rem' }}>Dims (W x H)</th>
                      <th style={{ padding: '0.5rem' }}>Original Type</th>
                      {quoteColumns.map((col, idx) => (
                        <th key={col.id} style={{ padding: '0.5rem', borderLeft: '1px solid rgba(255,255,255,0.2)', minWidth: '250px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                            <input 
                              type="text" 
                              value={col.name} 
                              onChange={(e) => {
                                const newCols = [...quoteColumns];
                                newCols[idx].name = e.target.value;
                                setQuoteColumns(newCols);
                              }} 
                              style={{ width: '80%', fontWeight: 'bold' }} 
                            />
                            {quoteColumns.length > 1 && (
                              <button 
                                onClick={() => {
                                  setQuoteColumns(quoteColumns.filter(c => c.id !== col.id));
                                  // Optionally clean up pricingData, but not strictly necessary
                                }}
                                style={{ background: 'transparent', color: 'var(--error)', border: 'none', cursor: 'pointer', fontSize: '1.2rem' }}
                                title="Remove Column"
                              >
                                ✕
                              </button>
                            )}
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', opacity: 0.7, fontSize: '0.8rem' }}>
                            <span style={{ width: '70px' }}>Fact. Cost</span>
                            <span style={{ width: '70px' }}>Upchg</span>
                            <span style={{ flex: 1, textAlign: 'right' }}>Final</span>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {blindsList.map(blind => (
                      <tr key={blind.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.1)' }}>
                        <td style={{ padding: '0.5rem', textTransform: 'capitalize' }}>{blind.location}</td>
                        <td style={{ padding: '0.5rem' }}>{blind.width}" x {blind.height}"</td>
                        <td style={{ padding: '0.5rem', textTransform: 'capitalize', fontSize: '0.8rem' }}>
                          {blind.blindType} <br/><span style={{opacity: 0.7}}>({blind.mechanism})</span>
                        </td>
                        {quoteColumns.map(col => (
                          <td key={col.id} style={{ padding: '0.5rem', borderLeft: '1px solid rgba(255,255,255,0.2)' }}>
                            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                              <input 
                                type="number" 
                                style={{ width: '70px', padding: '0.2rem' }}
                                value={pricingData[blind.id]?.[col.id]?.factoryCost || ''}
                                onChange={(e) => handlePriceUpdate(blind.id, col.id, 'factoryCost', e.target.value)}
                              />
                              <input 
                                type="number" 
                                style={{ width: '70px', padding: '0.2rem' }}
                                value={pricingData[blind.id]?.[col.id]?.manualUpcharge || ''}
                                onChange={(e) => handlePriceUpdate(blind.id, col.id, 'manualUpcharge', e.target.value)}
                              />
                              <span style={{ fontWeight: 'bold', marginLeft: 'auto', color: 'var(--primary-gold)' }}>
                                ${calculateBlindPrice(blind, col).toFixed(2)}
                              </span>
                            </div>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* EXTRAS */}
            <div className="glass-panel" style={{ marginBottom: '2rem' }}>
              <h2 style={{ marginBottom: '1rem' }}>4. Global Extras</h2>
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
                    placeholder="Price ($)" 
                    value={ex.price || ''}
                    onChange={(e) => {
                      const newExt = [...extras];
                      newExt[i].price = Number(e.target.value);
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
              <h2 style={{ marginBottom: '0.5rem' }}>5. Discount (Optional)</h2>
              <p style={{ fontSize: '0.85rem', opacity: 0.7, marginBottom: '1rem' }}>
                Leave blank if this order has no discount — it will not appear on the quote.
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
              <div style={{ display: 'flex', gap: '2rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                {quoteColumns.map(col => (
                  <div key={col.id} style={{ padding: '1rem', background: 'rgba(255,255,255,0.05)', borderRadius: '8px', minWidth: '250px', textAlign: 'right' }}>
                    <h3 style={{ color: 'var(--primary-gold)', marginBottom: '1rem' }}>{col.name}</h3>
                    <div style={{ fontSize: '1.1rem', marginBottom: '0.5rem' }}>
                      Blinds Subtotal: <strong>${getSubtotal(col).toFixed(2)}</strong>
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
                        <strong>-${getDiscountAmount(col).toFixed(2)}</strong>
                        {discountDescription.trim() && (
                          <div style={{ fontSize: '0.8rem', opacity: 0.75, marginTop: '0.25rem', fontStyle: 'italic' }}>
                            {discountDescription.trim()}
                          </div>
                        )}
                      </div>
                    )}
                    <div style={{ fontSize: '1.5rem', color: 'var(--primary-gold)', fontWeight: 'bold', marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid var(--glass-border)' }}>
                      Total: ${getTotal(col).toFixed(2)}
                    </div>
                  </div>
                ))}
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
                  {quoteColumns.map(col => (
                    <th key={col.id} style={{ padding: '10px', borderBottom: '1px solid #ccc', textAlign: 'right' }}>{col.name} Price</th>
                  ))}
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
                    {quoteColumns.map(col => (
                      <td key={col.id} style={{ padding: '10px', borderBottom: '1px solid #eee', textAlign: 'right', fontWeight: 'bold' }}>
                        ${calculateBlindPrice(blind, col).toFixed(2)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Extras */}
            {extras.some(e => e.name && e.price > 0) && (
              <>
                <h3 style={{ borderBottom: '1px solid #eee', paddingBottom: '10px', marginBottom: '15px' }}>Additional Extras</h3>
                <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '30px', fontSize: '14px' }}>
                  <tbody>
                    {extras.filter(e => e.name && e.price > 0).map((ex, i) => (
                      <tr key={i}>
                        <td style={{ padding: '10px', borderBottom: '1px solid #eee' }}>{ex.name}</td>
                        <td style={{ padding: '10px', borderBottom: '1px solid #eee', textAlign: 'right', fontWeight: 'bold' }}>
                          ${ex.price.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            {/* Totals */}
            <div style={{ display: 'flex', gap: '2rem', justifyContent: 'flex-end', marginBottom: '40px' }}>
              {quoteColumns.map(col => (
                <div key={col.id} style={{ width: '250px', backgroundColor: '#f9f9f9', padding: '20px', borderRadius: '4px', textAlign: 'right' }}>
                  <h3 style={{ margin: '0 0 10px 0', color: '#D4AF37' }}>{col.name}</h3>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', color: '#666' }}>
                    <span>Subtotal:</span>
                    <span>${getSubtotal(col).toFixed(2)}</span>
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
                        <span>-${getDiscountAmount(col).toFixed(2)}</span>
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
                    <span>${getTotal(col).toFixed(2)}</span>
                  </div>
                </div>
              ))}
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

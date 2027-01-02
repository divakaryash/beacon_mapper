import React, { useEffect, useState } from 'react';
export default function ComputationLoader({ label = 'Computing…' }){
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    // Brief cached updates should not flash an overlay or steal attention.
    const timer = setTimeout(() => setVisible(true), 180);
    return () => clearTimeout(timer);
  }, []);
  if (!visible) return null;
  return <div className="computation-loader" role="status" aria-live="polite"><span className="computation-spinner" aria-hidden="true"/><strong>{label}</strong><span>Please wait while the map updates.</span></div>;
}

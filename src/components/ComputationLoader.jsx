import React from 'react';
export default function ComputationLoader({ label = 'Computing…' }){
  return <div className="computation-loader" role="status" aria-live="polite"><span className="computation-spinner" aria-hidden="true"/><strong>{label}</strong><span>Please wait while the map updates.</span></div>;
}

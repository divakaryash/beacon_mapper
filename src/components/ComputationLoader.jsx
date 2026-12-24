import React from 'react';
export default function ComputationLoader(){
  return <div className="computation-loader" role="status" aria-live="polite"><span className="computation-spinner" aria-hidden="true"/><strong>Computing…</strong><span>Please wait while the map updates.</span></div>;
}

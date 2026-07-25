import React from "react";

export function AmbientGlowBackground() {
  return (
    <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none mix-blend-normal hidden dark:block" aria-hidden="true">
      {/* Deep, ultra-smooth bottom edge glow reminiscent of the Web3 USDL shot */}
      <div 
        className="absolute bottom-[-300px] left-1/2 -translate-x-1/2 w-[1400px] h-[800px] opacity-[0.3] dark:opacity-[0.45]"
        style={{
          background: 'radial-gradient(ellipse at bottom, var(--risk-medium) 0%, var(--brand) 50%, transparent 70%)',
          filter: 'blur(120px)',
          transform: 'translateZ(0)', // Force GPU acceleration for smooth rendering
        }}
      />
      
      {/* A slightly brighter core to the glow right at the very bottom center */}
      <div 
        className="absolute bottom-[-100px] left-1/2 -translate-x-1/2 w-[600px] h-[300px] opacity-[0.6] dark:opacity-[0.8]"
        style={{
          background: 'radial-gradient(ellipse at bottom, var(--risk-medium) 0%, transparent 70%)',
          filter: 'blur(80px)',
          transform: 'translateZ(0)',
        }}
      />
    </div>
  );
}

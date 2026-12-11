import React, { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

export default function BarcodeGraphic({
  value,
  format = 'CODE128',
  height = 38,
  width = 1.6,
  fontSize = 11,
  displayValue = true,
  className = '',
}) {
  const svgRef = useRef(null);

  useEffect(() => {
    if (!svgRef.current || !value) return;
    try {
      JsBarcode(svgRef.current, String(value), {
        format,
        height,
        width,
        fontSize,
        displayValue,
        margin: 4,
        background: '#ffffff',
        lineColor: '#0f172a',
      });
    } catch {
      // Fallback to CODE128 if value doesn't match e.g. EAN13 checksum
      try {
        JsBarcode(svgRef.current, String(value), {
          format: 'CODE128',
          height,
          width,
          fontSize,
          displayValue,
          margin: 4,
          background: '#ffffff',
          lineColor: '#0f172a',
        });
      } catch {
        // Ignore unrenderable strings
      }
    }
  }, [value, format, height, width, fontSize, displayValue]);

  if (!value) return null;
  return <svg ref={svgRef} className={className} />;
}

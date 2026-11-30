import React, { useRef, useState, useEffect, useCallback } from 'react';

interface KnobProps {
  value: number;
  min: number;
  max: number;
  onChange: (val: number) => void;
  onDoubleClick?: () => void;
  size?: number;
  label?: string;
  bipolar?: boolean;
  accentColor?: string;
}

export const Knob: React.FC<KnobProps> = ({ 
  value, 
  min, 
  max, 
  onChange, 
  onDoubleClick,
  size = 32,
  label,
  bipolar = false,
  accentColor
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const startY = useRef(0);
  const startValue = useRef(0);

  const percentage = Math.max(0, Math.min(1, (value - min) / (max - min)));
  // Rotación: de -135deg a 135deg (270 grados totales)
  const rotation = -135 + (percentage * 270);

  const handleMouseDown = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setIsDragging(true);
    startY.current = e.clientY;
    startValue.current = value;
  };

  const handleMouseMove = useCallback((e: MouseEvent) => {
    if (!isDragging) return;
    
    const deltaY = startY.current - e.clientY;
    // Sensibilidad: 100px normal, 320px con Shift para ajuste fino
    const sensitivity = e.shiftKey ? 320 : 100;
    const deltaValue = (deltaY / sensitivity) * (max - min);
    
    let newValue = startValue.current + deltaValue;
    newValue = Math.max(min, Math.min(max, newValue));
    if (bipolar) {
      const center = (min + max) / 2;
      if (Math.abs(newValue - center) < (max - min) * 0.025) {
        newValue = center;
      }
    }
    onChange(newValue);
  }, [isDragging, min, max, bipolar, onChange]);

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  useEffect(() => {
    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, handleMouseMove, handleMouseUp]);

  return (
    <div 
      className="knob-container" 
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onDoubleClick?.();
      }}
      draggable={false}
      onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }}
    >
      <div 
        className={`knob-body ${isDragging ? 'dragging' : ''} ${bipolar ? 'bipolar' : ''}`}
        style={{
          width: size,
          height: size,
          ...(accentColor && isDragging ? { borderColor: accentColor } : {})
        }}
        onMouseDown={handleMouseDown}
        draggable={false}
        onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }}
      >
        <div 
          className="knob-indicator"
          style={{
            transform: `rotate(${rotation}deg)`,
            ...(accentColor ? { backgroundColor: accentColor } : {})
          }}
        />
      </div>
      {label && <div className="knob-label">{label}</div>}
    </div>
  );
};

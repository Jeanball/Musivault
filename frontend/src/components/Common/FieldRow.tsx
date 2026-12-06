import React from 'react';

interface FieldRowProps {
    label: string;
    children: React.ReactNode;
}

const FieldRow: React.FC<FieldRowProps> = ({ label, children }) => (
    <div className="flex items-baseline gap-4 py-2.5 border-b border-base-300">
        <span className="w-28 sm:w-32 shrink-0 text-xs uppercase tracking-wide text-base-content/60 wrap-break-word">{label}</span>
        <div className="flex-1 min-w-0 flex items-baseline gap-2 flex-wrap wrap-break-word [&>*]:min-w-0 [&>*]:max-w-full">{children}</div>
    </div>
);

export default FieldRow;

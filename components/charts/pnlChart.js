import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

export default function PnlTrendChart({ data }) {
  // Formatter for the Y-axis to show currency
  const formatCurrency = (value) => `₹${(value / 1000).toFixed(0)}k`;

  return (
    <ResponsiveContainer width="100%" height={400}>
      <LineChart
        data={data}
        margin={{ top: 5, right: 30, left: 20, bottom: 5 }}
      >
        <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
        <XAxis dataKey="month" stroke="#9CA3AF" />
        <YAxis tickFormatter={formatCurrency} stroke="#9CA3AF" />
        <Tooltip 
          formatter={(value) => `₹${value.toLocaleString()}`}
          contentStyle={{
            backgroundColor: '#1F2937',
            border: '1px solid #374151',
            borderRadius: '8px',
            color: '#F9FAFB'
          }}
        />
        <Legend wrapperStyle={{ color: '#F9FAFB' }} />
        <Line type="monotone" dataKey="revenue" stroke="#3B82F6" strokeWidth={2} name="Revenue" />
        <Line type="monotone" dataKey="operating_expenses" stroke="#F97316" strokeWidth={2} name="Operating Expenses" />
      </LineChart>
    </ResponsiveContainer>
  );
}

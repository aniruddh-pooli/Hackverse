// pages/index.js

import { useState } from 'react';
import Link from 'next/link';
import OCRBankStatementReader from '../components/OCRBankStatementReader';
import OCRPnLStatementReader from '../components/pnlStatementReader';
import OCRGstReader from '../components/gstReader';
import ChatBot from '../components/chatBot';

export default function HomePage() {
  const [analysisSummary, setAnalysisSummary] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [isBankStatementProcessed, setIsBankStatementProcessed] = useState(false);
  const [isPnlProcessed, setIsPnlProcessed] = useState(false);
  const [isGstProcessed, setIsGstProcessed] = useState(false);

  const handleGetAnalysis = async () => {
    setIsLoading(true);
    setError('');
    setAnalysisSummary('');
    try {
      const response = await fetch('/api/getAnalysis');
      if (!response.ok) {
        throw new Error('Failed to fetch analysis from the server.');
      }
      const data = await response.json();
      setAnalysisSummary(data.summary);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const areBothStatementsProcessed = isBankStatementProcessed && isPnlProcessed && isGstProcessed;

  return (
    <div className="min-h-screen bg-white">
      {/* Header */}
      <div className="bg-black text-white py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <h1 className="text-5xl md:text-6xl font-bold mb-6">
              SMELA
            </h1>
            <p className="text-xl text-gray-300 max-w-3xl mx-auto leading-relaxed">
              Revolutionalizing Loan Approvals
            </p>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="space-y-8">
          {/* Progress Indicator */}
          <div className="bg-gray-50 rounded-lg p-6 border border-gray-200">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-2xl font-bold text-gray-900">Document Processing Status</h2>
              <div className="flex space-x-2">
                <div className={`w-3 h-3 rounded-full ${isBankStatementProcessed ? 'bg-green-500' : 'bg-gray-300'}`}></div>
                <div className={`w-3 h-3 rounded-full ${isPnlProcessed ? 'bg-green-500' : 'bg-gray-300'}`}></div>
                <div className={`w-3 h-3 rounded-full ${isGstProcessed ? 'bg-green-500' : 'bg-gray-300'}`}></div>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className={`p-4 rounded-lg border-2 transition-all duration-300 ${
                isBankStatementProcessed 
                  ? 'border-green-500 bg-green-50' 
                  : 'border-gray-200 bg-white'
              }`}>
                <div className="flex items-center space-x-3">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center ${
                    isBankStatementProcessed ? 'bg-green-500' : 'bg-gray-300'
                  }`}>
                    {isBankStatementProcessed ? (
                      <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    ) : (
                      <span className="text-white text-sm font-bold">1</span>
                    )}
                  </div>
                  <div>
                    <h3 className="font-semibold text-gray-900">Bank Statement</h3>
                    <p className="text-sm text-gray-500">Transaction data</p>
                  </div>
                </div>
              </div>
              
              <div className={`p-4 rounded-lg border-2 transition-all duration-300 ${
                isPnlProcessed 
                  ? 'border-green-500 bg-green-50' 
                  : 'border-gray-200 bg-white'
              }`}>
                <div className="flex items-center space-x-3">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center ${
                    isPnlProcessed ? 'bg-green-500' : 'bg-gray-300'
                  }`}>
                    {isPnlProcessed ? (
                      <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    ) : (
                      <span className="text-white text-sm font-bold">2</span>
                    )}
                  </div>
                  <div>
                    <h3 className="font-semibold text-gray-900">P&L Statement</h3>
                    <p className="text-sm text-gray-500">Financial performance</p>
                  </div>
                </div>
              </div>
              
              <div className={`p-4 rounded-lg border-2 transition-all duration-300 ${
                isGstProcessed 
                  ? 'border-green-500 bg-green-50' 
                  : 'border-gray-200 bg-white'
              }`}>
                <div className="flex items-center space-x-3">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center ${
                    isGstProcessed ? 'bg-green-500' : 'bg-gray-300'
                  }`}>
                    {isGstProcessed ? (
                      <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    ) : (
                      <span className="text-white text-sm font-bold">3</span>
                    )}
                  </div>
                  <div>
                    <h3 className="font-semibold text-gray-900">GST Return</h3>
                    <p className="text-sm text-gray-500">Tax compliance</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Document Uploaders */}
          <OCRBankStatementReader onProcessComplete={setIsBankStatementProcessed} />
          <OCRPnLStatementReader onProcessComplete={setIsPnlProcessed} />
          <OCRGstReader onProcessComplete={setIsGstProcessed} />

          {/* Analysis Section */}
          <div className="bg-gray-50 rounded-lg p-8 border border-gray-200">
            <div className="text-center mb-8">
              <h2 className="text-3xl font-bold text-gray-900 mb-4">Advanced Analytics</h2>
              <p className="text-gray-600 max-w-2xl mx-auto">
                Unlock comprehensive financial insights with our AI-powered analysis engine
              </p>
            </div>
            
            <div className="flex flex-col md:flex-row items-center justify-center gap-6">
              <Link 
                href="/deep-analytics"
                className={`group relative px-8 py-4 rounded-lg font-semibold text-lg transition-all duration-300 ${
                  areBothStatementsProcessed 
                    ? 'bg-black text-white hover:bg-gray-800 shadow-lg' 
                    : 'bg-gray-300 text-gray-500 cursor-not-allowed'
                }`}
                aria-disabled={!areBothStatementsProcessed}
                tabIndex={!areBothStatementsProcessed ? -1 : undefined}
              >
                <span className="flex items-center space-x-2">
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                  </svg>
                  <span>Deep Analytics Dashboard</span>
                </span>
                {!areBothStatementsProcessed && (
                  <div className="absolute -top-2 -right-2 w-4 h-4 bg-red-500 rounded-full flex items-center justify-center">
                    <span className="text-white text-xs">!</span>
                  </div>
                )}
              </Link>
            </div>
            
            {analysisSummary && (
              <div className="mt-8 p-6 bg-green-50 border border-green-200 rounded-lg">
                <h3 className="text-lg font-semibold mb-3 text-green-900">Analysis Summary:</h3>
                <p className="text-gray-800 leading-relaxed">{analysisSummary}</p>
              </div>
            )}
            
            {error && (
              <div className="mt-8 p-6 bg-red-50 border border-red-200 rounded-lg">
                <h3 className="text-lg font-semibold mb-3 text-red-900">Error:</h3>
                <p className="text-gray-800">{error}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Chat Bot */}
      <div className="fixed bottom-6 right-6 z-50">
        <ChatBot />
      </div>
    </div>
  );
}
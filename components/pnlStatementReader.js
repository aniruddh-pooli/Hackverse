// components/FinancialDataTableReader.js

import { useState } from 'react';
import { supabase } from '../lib/supabase'; // Make sure you have this file
import Tesseract from 'tesseract.js';
import * as pdfjsLib from 'pdfjs-dist';

import { updatePnLData } from '../lib/dataStore';

// Set up PDF.js worker
if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.js`;
}

// **NEW, MORE ROBUST PARSER**
// This parser no longer relies on reading headers. It identifies data rows
// by the month format (e.g., "Jan-24") and assumes a fixed column order.
const DataTableParser = {
  parse: (text) => {
    const dataRows = [];
    const lines = text.split('\n');

    for (const line of lines) {
      const trimmedLine = line.trim();
      // Check if the line starts with the typical month format (e.g., "Jan-24")
      if (/^[A-Za-z]{3}-\d{2}/.test(trimmedLine)) {
        const values = trimmedLine.split(/\s+/); // Split the row by spaces

        // Ensure we have enough columns, otherwise skip the row
        if (values.length >= 6) {
          const rowObject = {
            month: values[0],
            revenue: values[1],
            operating_expenses: values[2],
            interest_expense: values[3],
            emi_total: values[4],
            cash_on_hand: values[5],
          };
          dataRows.push(rowObject);
        }
      }
    }
    return dataRows;
  }
};

export default function FinancialDataTableReader({ onProcessComplete }) {
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [ocrProgress, setOcrProgress] = useState('');
  const [ocrOutput, setOcrOutput] = useState('');
  
  const [parsedData, setParsedData] = useState([]); 

  const [aiAnalysis, setAiAnalysis] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  
  const [saveLoading, setSaveLoading] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const convertPDFToImages = async (file) => {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument(arrayBuffer).promise;
    const images = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      setOcrProgress(`Converting page ${i} of ${pdf.numPages} to image...`);
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 2.5 });
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      canvas.height = viewport.height;
      canvas.width = viewport.width;
      await page.render({ canvasContext: context, viewport }).promise;
      images.push(canvas.toDataURL('image/png'));
    }
    return images;
  };

  const performOCR = async (images) => {
    let fullText = '';
    for (let i = 0; i < images.length; i++) {
      setOcrProgress(`Processing page ${i + 1} of ${images.length} with OCR...`);
      const { data: { text } } = await Tesseract.recognize(
        images[i], 'eng', {
          logger: m => { if (m.status === 'recognizing text') setOcrProgress(`Page ${i + 1}: ${Math.round(m.progress * 100)}% complete`); },
          tessedit_pageseg_mode: 6,
        }
      );
      fullText += `\n${text}`;
    }
    return fullText;
  };

  const handleFileUpload = async (event) => {
    const uploadedFile = event.target.files[0];
    if (!uploadedFile) return;
    setFile(uploadedFile);
    setLoading(true);
    setError('');
    setOcrProgress('');
    setOcrOutput('');
    setParsedData([]);
    setAiAnalysis('');
    setAiError('');
    setSaveSuccess(false);
    if (onProcessComplete) onProcessComplete(false);

    try {
      const images = await convertPDFToImages(uploadedFile);
      const extractedText = await performOCR(images);
      setOcrOutput(extractedText);
      updatePnLData(extractedText); 
      
      setOcrProgress('Parsing data structure...');
      const data = DataTableParser.parse(extractedText);
      setParsedData(data);

      if (data.length === 0) {
        setError("Could not find any data rows matching the expected format (e.g., 'Jan-24 ...'). Please check the document.");
        if (onProcessComplete) onProcessComplete(false);
      } else {
        setOcrProgress(`Parsing complete! Found ${data.length} rows.`);
        if (onProcessComplete) onProcessComplete(true);
      }
    } catch (err) {
      setError('Error processing document: ' + err.message);
      if (onProcessComplete) onProcessComplete(false);
    } finally {
      setLoading(false);
    }
  };

  const handleAiAnalysis = async () => {
    if (!ocrOutput) {
      setAiError('No OCR data is available to analyze.');
      return;
    }
    setAiLoading(true);
    setAiError('');
    setAiAnalysis('');
    try {
      const response = await fetch('/api/analyzePNL', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ocrOutput: ocrOutput }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.details || 'An unknown error occurred during analysis.');
      }
      setAiAnalysis(data.analysis);
    } catch (err) {
      setAiError(err.message);
    } finally {
      setAiLoading(false);
    }
  };
  
  const saveToDatabase = async () => {
    if (!parsedData || parsedData.length === 0) {
      setError('No parsed data available to save.');
      return;
    }

    setSaveLoading(true);
    setSaveSuccess(false);
    setError('');

    try {
      // Clean and convert parsed string data to the correct numeric types for the database
      const dataToInsert = parsedData.map(row => ({
        month: row.month,
        revenue: parseFloat(String(row.revenue)?.replace(/,/g, '')) || 0,
        operating_expenses: parseFloat(String(row.operating_expenses)?.replace(/,/g, '')) || 0,
        interest_expense: parseFloat(String(row.interest_expense)?.replace(/,/g, '')) || 0,
        emi_total: parseFloat(String(row.emi_total)?.replace(/,/g, '')) || 0,
        cash_on_hand: parseFloat(String(row.cash_on_hand)?.replace(/,/g, '')) || 0,
      }));

      const { error } = await supabase
        .from('pnl')
        .insert(dataToInsert);

      if (error) { throw error; }
      setSaveSuccess(true);
      
    } catch (err) {
      console.error('Database save error:', err);
      setError('Failed to save to database: ' + err.message);
    } finally {
      setSaveLoading(false);
    }
  };

  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-8">
      <div className="text-center mb-8">
        <div className="flex items-center justify-center w-12 h-12 rounded-full bg-black mx-auto mb-4">
          <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
          </svg>
        </div>
        <h2 className="text-3xl font-bold text-gray-900 mb-4">P&L Statement Processor</h2>
        <p className="text-gray-600 max-w-2xl mx-auto">
          Upload your Profit & Loss statement and extract financial performance data automatically
        </p>
      </div>

      <div className="mb-8">
        <div className="flex items-center justify-center w-full">
          <label className="group relative flex flex-col items-center justify-center w-full h-40 border-2 border-dashed rounded-lg cursor-pointer transition-all duration-300 hover:shadow-md bg-gray-50 border-gray-300 hover:border-black hover:bg-gray-100">
            <div className="flex flex-col items-center justify-center pt-5 pb-6">
              <div className="w-12 h-12 rounded-full bg-black flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
              </div>
              <p className="mb-2 text-lg text-gray-900 font-semibold">
                <span className="text-black">Click to upload</span> your P&L statement
              </p>
              <p className="text-sm text-gray-500">PDF, PNG, JPG files</p>
            </div>
            <input type="file" className="hidden" accept=".pdf,image/*" onChange={handleFileUpload} disabled={loading} />
          </label>
        </div>
        
        {file && (
          <div className="mt-4 p-4 bg-green-50 rounded-lg border border-green-200">
            <div className="flex items-center space-x-3">
              <svg className="w-5 h-5 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <span className="text-gray-900">{file.name}</span>
            </div>
          </div>
        )}
        
        {loading && (
          <div className="mt-6 flex flex-col items-center justify-center p-6 bg-gray-50 rounded-lg border border-gray-200">
            <div className="relative">
              <div className="w-12 h-12 border-4 border-gray-300 border-t-black rounded-full animate-spin"></div>
            </div>
            <p className="mt-4 text-gray-900 font-medium">{ocrProgress || 'Processing...'}</p>
          </div>
        )}
        
        {error && (
          <div className="mt-4 p-4 bg-red-50 border border-red-200 rounded-lg">
            <div className="flex items-center space-x-2">
              <svg className="w-5 h-5 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <span className="text-red-700">{error}</span>
            </div>
          </div>
        )}
      </div>

      {ocrOutput && (
        <div className="bg-gray-50 rounded-lg border border-gray-200 p-6 mb-8">
          <h3 className="text-xl font-semibold text-gray-900 mb-4 flex items-center space-x-2">
            <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            <span>Raw OCR Output</span>
          </h3>
          <textarea 
            value={ocrOutput} 
            readOnly 
            className="w-full h-96 p-4 bg-white border border-gray-300 rounded-lg font-mono text-xs text-gray-700 resize-none focus:outline-none focus:ring-2 focus:ring-black" 
          />
          
          {saveSuccess && (
            <div className="mt-4 p-4 bg-green-50 border border-green-200 rounded-lg">
              <div className="flex items-center space-x-2">
                <svg className="w-5 h-5 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                <span className="text-green-800">Success! Your P&L data has been saved to the database.</span>
              </div>
            </div>
          )}
          
          {parsedData.length > 0 && (
            <div className="mt-4">
              <button
                onClick={saveToDatabase}
                disabled={saveLoading || saveSuccess}
                className={`px-6 py-3 text-white font-semibold rounded-lg shadow-md transition-all duration-300 flex items-center space-x-2 ${
                  saveSuccess 
                    ? 'bg-green-600 hover:bg-green-700 cursor-default' 
                    : saveLoading 
                      ? 'bg-gray-400 cursor-not-allowed'
                      : 'bg-black hover:bg-gray-800'
                }`}
              >
                {saveLoading ? (
                  <>
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                    <span>Saving...</span>
                  </>
                ) : saveSuccess ? (
                  <>
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                    <span>Saved ✓</span>
                  </>
                ) : (
                  <>
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 19a2 2 0 01-2-2V7a2 2 0 012-2h4l2 2h4a2 2 0 012 2v1M5 19a2 2 0 002 2h2a2 2 0 002-2v-5a2 2 0 00-2-2H9a2 2 0 00-2 2v5a2 2 0 01-2 2z" />
                    </svg>
                    <span>Save Data</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      )}

      {ocrOutput && (
        <div className="bg-gray-50 rounded-lg border border-gray-200 p-6">
          <div className="text-center mb-6">
            <h3 className="text-xl font-semibold text-gray-900 mb-2">AI-Powered Financial Insights</h3>
            <p className="text-gray-600">Get intelligent analysis of your P&L performance</p>
          </div>
          
          <div className="flex justify-center mb-6">
            <button 
              onClick={handleAiAnalysis} 
              disabled={aiLoading} 
              className="px-6 py-3 bg-black text-white font-semibold rounded-lg shadow-md hover:bg-gray-800 transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed flex items-center space-x-2"
            >
              {aiLoading ? (
                <>
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  <span>Analyzing...</span>
                </>
              ) : (
                <>
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                  </svg>
                  <span>Analyze with Watsonx AI</span>
                </>
              )}
            </button>
          </div>
          
          {aiError && (
            <div className="p-4 bg-red-50 border border-red-200 rounded-lg">
              <div className="flex items-center space-x-2">
                <svg className="w-5 h-5 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <span className="text-red-700">{aiError}</span>
              </div>
            </div>
          )}
          
          {aiAnalysis && (
            <div className="p-6 bg-blue-50 border border-blue-200 rounded-lg">
              <h4 className="text-lg font-semibold mb-3 text-blue-900 flex items-center space-x-2">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                </svg>
                <span>AI Financial Summary</span>
              </h4>
              <p className="text-gray-800 leading-relaxed whitespace-pre-wrap">{aiAnalysis}</p>
            </div>
          )}
        </div>
      )}

      {/* Instructions */}
      <div className="mt-8 p-6 bg-gray-50 rounded-lg border border-gray-200">
        <h3 className="text-lg font-semibold text-gray-900 mb-4 flex items-center space-x-2">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span>How to Use</span>
        </h3>
        <ul className="space-y-2 text-gray-700">
          <li className="flex items-start space-x-2">
            <span className="w-2 h-2 bg-black rounded-full mt-2 flex-shrink-0"></span>
            <span>Upload your Profit & Loss (PnL) statement in PDF or image format</span>
          </li>
          <li className="flex items-start space-x-2">
            <span className="w-2 h-2 bg-black rounded-full mt-2 flex-shrink-0"></span>
            <span>The system will automatically run OCR to extract text from your document</span>
          </li>
          <li className="flex items-start space-x-2">
            <span className="w-2 h-2 bg-black rounded-full mt-2 flex-shrink-0"></span>
            <span>Rows should follow the format <code className="bg-gray-200 px-1 rounded">Jan-24 Revenue Expenses Interest EMI Cash</code></span>
          </li>
          <li className="flex items-start space-x-2">
            <span className="w-2 h-2 bg-black rounded-full mt-2 flex-shrink-0"></span>
            <span>Review the extracted data and save to the <code className="bg-gray-200 px-1 rounded">pnl</code> database table</span>
          </li>
          <li className="flex items-start space-x-2">
            <span className="w-2 h-2 bg-black rounded-full mt-2 flex-shrink-0"></span>
            <span>Optionally generate AI-powered financial insights</span>
          </li>
        </ul>
      </div>
         

       
    </div>
  );
}
// components/OCRBankStatementReader.js

import { useState } from 'react';
import { getParser } from '../components/parsers';
import { SUPPORTED_BANKS, DEFAULT_BANK } from './utils/constants.js';
import { supabase } from '../lib/supabase';
import Tesseract from 'tesseract.js';
import * as pdfjsLib from 'pdfjs-dist';
import { updateBankData } from '../lib/datastore';

if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.js`;
}

export default function OCRBankStatementReader({ onProcessComplete }) {
  const [file, setFile] = useState(null);
  const [selectedBank, setSelectedBank] = useState(DEFAULT_BANK);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [ocrProgress, setOcrProgress] = useState('');
  const [useOCR, setUseOCR] = useState(false);
  const [ocrOutput, setOcrOutput] = useState('');
  const [cleanedOutput, setCleanedOutput] = useState('');
  const [simplifiedOutput, setSimplifiedOutput] = useState('');
  const [categorizedOutput, setCategorizedOutput] = useState('');
  const [aiAnalysis, setAiAnalysis] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [saveLoading, setSaveLoading] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Parse categorized output into structured data
  const parseCategorizedData = (categorizedText) => {
    const transactions = [];
    const lines = categorizedText.split('\n');
    
    console.log('Parsing categorized data, total lines:', lines.length);
    
    for (const line of lines) {
      const trimmedLine = line.trim();
      if (!trimmedLine || trimmedLine.startsWith('=') || trimmedLine.includes('PAGE')) continue;
      
      console.log('Processing line:', trimmedLine);
      
      if (trimmedLine.includes('|')) {
        const parts = trimmedLine.split('|').map(part => part.trim());
        
        if (parts.length >= 4) {
          const [dateStr, description, amountStr, transactionType] = parts;
          
          console.log('Pipe-separated parts:', { dateStr, description, amountStr, transactionType });
          
          let parsedDate;
          try {
            const dateMatch = dateStr.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
            if (dateMatch) {
              let [, day, month, year] = dateMatch;
              if (year.length === 2) {
                year = parseInt(year) < 50 ? `20${year}` : `19${year}`;
              }
              parsedDate = new Date(`${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`).toISOString();
            } else {
              console.log('Date format not recognized:', dateStr);
              continue;
            }
          } catch (e) {
            console.log('Invalid date format:', dateStr, e);
            continue;
          }
          
          const cleanAmount = amountStr.replace(/[,\s]/g, '');
          let numericAmount = parseFloat(cleanAmount);
          
          if (isNaN(numericAmount)) {
            console.log('Invalid amount:', amountStr);
            continue;
          }
          
          if (transactionType.toUpperCase().includes('DEBIT')) {
            numericAmount = Math.abs(numericAmount);
          } else if (transactionType.toUpperCase().includes('CREDIT')) {
            numericAmount = Math.abs(numericAmount);
          }
          
          const transaction = {
            date: parsedDate,
            description: description || 'Unknown Transaction',
            amount: numericAmount,
            category: transactionType || 'Uncategorized',
            bank: selectedBank,
            raw_text: trimmedLine
          };
          
          console.log('Successfully parsed transaction:', transaction);
          transactions.push(transaction);
        } else {
          console.log('Line has pipes but insufficient parts:', parts);
        }
      } else {
        const dateMatch = trimmedLine.match(/(\d{1,2}\/\d{1,2}\/\d{2,4})/);
        const amountMatch = trimmedLine.match(/(\d+\.?\d{0,2})/);
        
        if (dateMatch && amountMatch) {
          console.log('Fallback parsing for line without pipes');
        } else {
          console.log('Skipping line - no recognizable format:', trimmedLine);
        }
      }
    }
    
    console.log('Total transactions parsed:', transactions.length);
    return transactions;
  };

  const saveToDatabase = async () => {
    if (!categorizedOutput) {
      setError('No data to save. Please process a statement first.');
      return;
    }

    setSaveLoading(true);
    setSaveSuccess(false);
    setError('');

    try {
      const transactions = parseCategorizedData(categorizedOutput);
      
      if (transactions.length === 0) {
        throw new Error('No valid transactions found to save');
      }

      const transactionsToInsert = transactions.map(transaction => ({
        date: transaction.date,
        receiver_sender: transaction.description,
        amount: transaction.amount,
        transaction_type: transaction.category,
      }));

      const { error } = await supabase
        .from('transactions')
        .insert(transactionsToInsert);

      if (error) throw error;

      setSaveSuccess(true);
      setOcrProgress(`Successfully saved ${transactions.length} transactions to database!`);
      
    } catch (err) {
      console.error('Database save error:', err);
      setError('Failed to save to database: ' + err.message);
    } finally {
      setSaveLoading(false);
    }
  };

  const convertPDFToImages = async (file) => {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument(arrayBuffer).promise;
      const images = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        setOcrProgress(`Converting page ${i} of ${pdf.numPages} to image...`);
        const page = await pdf.getPage(i);
        const scale = 2.0;
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        canvas.height = viewport.height;
        canvas.width = viewport.width;
        await page.render({ canvasContext: context, viewport }).promise;
        const imageData = canvas.toDataURL('image/png');
        images.push(imageData);
      }
      return images;
    } catch (error) {
      throw new Error('Failed to convert PDF to images: ' + error.message);
    }
  };

  const performOCR = async (images) => {
    let fullText = '';
    for (let i = 0; i < images.length; i++) {
      setOcrProgress(`Processing page ${i + 1} of ${images.length} with OCR...`);
      try {
        const { data: { text } } = await Tesseract.recognize(
          images[i], 'eng', {
            logger: m => {
              if (m.status === 'recognizing text') {
                setOcrProgress(`Page ${i + 1}: ${Math.round(m.progress * 100)}% complete`);
              }
            },
            tessedit_pageseg_mode: 4,
            preserve_interword_spaces: '1',
          }
        );
        fullText += `=== PAGE ${i + 1} ===\n${text}\n\n`;
      } catch (error) {
        console.error('OCR error on page', i + 1, error);
        throw new Error(`OCR failed on page ${i + 1}: ${error.message}`);
      }
    }
    return fullText;
  };

  const extractTextFromPDF = async (file) => {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const pdf = await pdfjsLib.getDocument(arrayBuffer).promise;
      let fullText = '';
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const textContent = await page.getTextContent();
        const pageText = textContent.items.map(item => item.str).join(' ');
        fullText += pageText + '\n';
      }
      return fullText;
    } catch (error) {
      throw new Error('Failed to extract text from PDF: ' + error.message);
    }
  };

  const handleFileUpload = async (event) => {
    const uploadedFile = event.target.files[0];
    if (!uploadedFile) return;
    if (!uploadedFile.type.includes('pdf')) {
      setError('Please upload a PDF file');
      return;
    }
    setFile(uploadedFile);
    setLoading(true);
    setError('');
    setOcrProgress('');
    setOcrOutput('');
    setCleanedOutput('');
    setSimplifiedOutput('');
    setCategorizedOutput('');
    setSaveSuccess(false);
    if (onProcessComplete) onProcessComplete(false);

    try {
      const parser = getParser(selectedBank);
      let extractedText = '';
      if (useOCR) {
        const images = await convertPDFToImages(uploadedFile);
        extractedText = await performOCR(images);
        setOcrProgress('OCR completed! Processing...');
      } else {
        setOcrProgress('Extracting text from PDF...');
        extractedText = await extractTextFromPDF(uploadedFile);
      }
      setOcrOutput(extractedText);
      const cleaned = parser.cleanOCROutput(extractedText);
      setCleanedOutput(cleaned);
      const simplified = parser.cleanOCROutputSimplified(extractedText);
      setSimplifiedOutput(simplified);
      const categorized = parser.categorizeTransactions(simplified);
      setCategorizedOutput(categorized);
      updateBankData(categorized);
      if (!extractedText.trim()) {
        setError('No text found. Try enabling OCR mode for image-based PDFs.');
        setLoading(false);
        return;
      }
      setOcrProgress(`Processing completed using ${SUPPORTED_BANKS[selectedBank].name} parser!`);
      if (onProcessComplete) onProcessComplete(true);
    } catch (err) {
      console.error('Processing error:', err);
      setError('Error processing PDF: ' + err.message);
      setOcrProgress('');
      if (onProcessComplete) onProcessComplete(false);
    } finally {
      setLoading(false);
    }
  };

  const handleBankSelection = (bankCode) => {
    setSelectedBank(bankCode);
    if (file) {
      setOcrOutput('');
      setCleanedOutput('');
      setSimplifiedOutput('');
      setCategorizedOutput('');
      setSaveSuccess(false);
      if (onProcessComplete) onProcessComplete(false);
    }
  };

  const handleAiAnalysis = async () => {
    if (!categorizedOutput) {
      setAiError('No categorized data is available to analyze.');
      return;
    }
    setAiLoading(true);
    setAiError('');
    setAiAnalysis('');
    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ categorizedData: categorizedOutput }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.details || 'An unknown error occurred during analysis.');
      }
      setAiAnalysis(data.analysis);
    } catch (err) {
      console.error('AI Analysis Error:', err);
      setAiError(err.message);
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-8">
      <div className="text-center mb-8">
        <div className="flex items-center justify-center w-12 h-12 rounded-full bg-black mx-auto mb-4">
          <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
          </svg>
        </div>
        <h2 className="text-3xl font-bold text-gray-900 mb-4">Bank Statement Processor</h2>
        <p className="text-gray-600 max-w-2xl mx-auto">
          Upload your bank statement and let our AI extract and categorize all transactions automatically
        </p>
      </div>
      
      {/* Bank Selection */}
      <div className="mb-8">
        <h3 className="text-xl font-semibold text-gray-900 mb-6">Select Your Bank</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {Object.entries(SUPPORTED_BANKS).map(([code, bank]) => (
            <div 
              key={code} 
              onClick={() => handleBankSelection(code)}
              className={`group relative p-6 rounded-lg border-2 cursor-pointer transition-all duration-300 hover:shadow-md ${
                selectedBank === code
                  ? 'border-black bg-gray-50 shadow-md'
                  : code === 'HDFC'
                    ? 'border-gray-300 bg-white hover:border-gray-400 hover:bg-gray-50'
                    : 'border-gray-200 bg-gray-50 cursor-not-allowed opacity-50'
              }`}
            >
              <div className="flex items-center space-x-3">
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                  selectedBank === code ? 'bg-black' : 'bg-gray-300'
                }`}>
                  <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                  </svg>
                </div>
                <div>
                  <h4 className="font-semibold text-gray-900">{bank.name}</h4>
                  <p className="text-sm text-gray-500">{bank.description}</p>
                </div>
              </div>
              {selectedBank === code && (
                <div className="absolute top-2 right-2">
                  <div className="w-6 h-6 bg-black rounded-full flex items-center justify-center">
                    <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* OCR Toggle */}
      <div className="mb-8">
        <div className="flex items-center justify-center">
          <div className="bg-gray-100 p-4 rounded-lg border border-gray-300">
            <label className="flex items-center space-x-3 cursor-pointer">
              <div className="relative">
                <input 
                  type="checkbox" 
                  checked={useOCR} 
                  onChange={(e) => setUseOCR(e.target.checked)} 
                  className="sr-only"
                />
                <div className={`w-12 h-6 rounded-full transition-colors duration-300 ${
                  useOCR ? 'bg-black' : 'bg-gray-300'
                }`}>
                  <div className={`w-5 h-5 bg-white rounded-full transition-transform duration-300 transform ${
                    useOCR ? 'translate-x-6' : 'translate-x-1'
                  }`}></div>
                </div>
              </div>
              <span className="text-gray-900 font-medium">Enable OCR Mode</span>
              <span className="text-gray-500 text-sm">(Better for complex layouts)</span>
            </label>
          </div>
        </div>
      </div>
      
      {/* File Upload */}
      <div className="mb-8">
        <div className="flex items-center justify-center w-full">
          <label className="group relative flex flex-col items-center justify-center w-full h-40 border-2 border-dashed rounded-lg cursor-pointer transition-all duration-300 hover:shadow-md bg-gray-50 border-gray-300 hover:border-black hover:bg-gray-100">
            <div className="flex flex-col items-center justify-center pt-5 pb-6">
              <div className="w-12 h-12 rounded-full bg-black flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                </svg>
              </div>
              <p className="mb-2 text-lg text-gray-900 font-semibold">
                <span className="text-black">Click to upload</span> your {SUPPORTED_BANKS[selectedBank].name} statement
              </p>
              <p className="text-sm text-gray-500">PDF files only</p>
            </div>
            <input type="file" className="hidden" accept=".pdf" onChange={handleFileUpload} disabled={loading} />
          </label>
        </div>
        
        {file && (
          <div className="mt-4 p-4 bg-green-50 rounded-lg border border-green-200">
            <div className="flex items-center space-x-3">
              <svg className="w-5 h-5 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <span className="text-gray-900">{file.name}</span>
              <span className="text-gray-500">| {SUPPORTED_BANKS[selectedBank].name}</span>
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

      {/* Results Section */}
      {(ocrOutput || categorizedOutput) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          {ocrOutput && (
            <div className="bg-gray-50 rounded-lg border border-gray-200 p-6">
              <h3 className="text-lg font-semibold text-gray-900 mb-4 flex items-center space-x-2">
                <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <span>Raw OCR Output</span>
              </h3>
              <textarea 
                value={ocrOutput} 
                readOnly 
                className="w-full h-64 p-4 bg-white border border-gray-300 rounded-lg font-mono text-xs text-gray-700 resize-none focus:outline-none focus:ring-2 focus:ring-black" 
              />
            </div>
          )}
          
          {categorizedOutput && (
            <div className="bg-gray-50 rounded-lg border border-gray-200 p-6">
              <h3 className="text-lg font-semibold text-gray-900 mb-4 flex items-center space-x-2">
                <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
                </svg>
                <span>Categorized Transactions ({SUPPORTED_BANKS[selectedBank].name})</span>
              </h3>
              <textarea 
                value={categorizedOutput} 
                readOnly 
                className="w-full h-64 p-4 bg-white border border-gray-300 rounded-lg font-mono text-xs text-gray-700 resize-none focus:outline-none focus:ring-2 focus:ring-black" 
              />
              <div className="mt-4 flex gap-3">
                <button 
                  onClick={() => navigator.clipboard.writeText(categorizedOutput)} 
                  className="px-4 py-2 bg-gray-200 hover:bg-gray-300 text-gray-900 text-sm rounded-lg transition-colors flex items-center space-x-2"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                  </svg>
                  <span>Copy Data</span>
                </button>
                <button 
                  onClick={saveToDatabase}
                  disabled={saveLoading || saveSuccess}
                  className={`px-4 py-2 text-white text-sm rounded-lg transition-all duration-300 flex items-center space-x-2 ${
                    saveSuccess 
                      ? 'bg-green-600 hover:bg-green-700' 
                      : saveLoading 
                        ? 'bg-gray-400 cursor-not-allowed'
                        : 'bg-black hover:bg-gray-800'
                  }`}
                >
                  {saveLoading ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                      <span>Saving...</span>
                    </>
                  ) : saveSuccess ? (
                    <>
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                      <span>Saved ✓</span>
                    </>
                  ) : (
                    <>
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 19a2 2 0 01-2-2V7a2 2 0 012-2h4l2 2h4a2 2 0 012 2v1M5 19a2 2 0 002 2h2a2 2 0 002-2v-5a2 2 0 00-2-2H9a2 2 0 00-2 2v5a2 2 0 01-2 2z" />
                      </svg>
                      <span>Save to Database</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* AI Analysis Section */}
      {categorizedOutput && (
        <div className="bg-gray-50 rounded-lg border border-gray-200 p-6">
          <div className="text-center mb-6">
            <h3 className="text-xl font-semibold text-gray-900 mb-2">AI-Powered Financial Insights</h3>
            <p className="text-gray-600">Get intelligent analysis of your transaction patterns</p>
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
            <span>Select your bank before uploading a PDF statement</span>
          </li>
          <li className="flex items-start space-x-2">
            <span className="w-2 h-2 bg-black rounded-full mt-2 flex-shrink-0"></span>
            <span>Enable <strong>OCR Mode</strong> for image-based PDFs with complex layouts</span>
          </li>
          <li className="flex items-start space-x-2">
            <span className="w-2 h-2 bg-black rounded-full mt-2 flex-shrink-0"></span>
            <span>Review the extracted and categorized transactions</span>
          </li>
          <li className="flex items-start space-x-2">
            <span className="w-2 h-2 bg-black rounded-full mt-2 flex-shrink-0"></span>
            <span>Save to database and optionally generate AI insights</span>
          </li>
        </ul>
      </div>
    </div>
  );
}
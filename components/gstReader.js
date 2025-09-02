// components/GST3BDataTableReader.js

import { useState } from 'react';
import { supabase } from '../lib/supabase';
import Tesseract from 'tesseract.js';
import * as pdfjsLib from 'pdfjs-dist';

import { updateGSTData } from '../lib/dataStore';

// Setup PDF.js worker
if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.js`;
}

// --- GST3B Parser ---
const GST3BParser = {
  parse: (text) => {
    const sections = {
      outward_supplies: null,
      taxable_value: null,
      igst: null,
      cgst: null,
      sgst: null,
      cess: null,
      eligible_itc: null,
      itc_reversed: null,
      net_itc: null,
      tax_payable: null,
      tax_paid: null,
    };

    // Normalize text for easier regex matching
    const lowerText = text.toLowerCase();

    // Simple regex extractions (expand as needed)
    const getAmount = (pattern) => {
      const match = lowerText.match(pattern);
      if (!match) return null;
      const number = match[1].replace(/,/g, '');
      return parseFloat(number) || null;
    };

    sections.taxable_value = getAmount(/taxable value[^0-9]*([\d,]+\.\d{1,2})/);
    sections.igst = getAmount(/igst[^0-9]*([\d,]+\.\d{1,2})/);
    sections.cgst = getAmount(/cgst[^0-9]*([\d,]+\.\d{1,2})/);
    sections.sgst = getAmount(/sgst[^0-9]*([\d,]+\.\d{1,2})/);
    sections.cess = getAmount(/cess[^0-9]*([\d,]+\.\d{1,2})/);
    sections.eligible_itc = getAmount(/eligible itc[^0-9]*([\d,]+\.\d{1,2})/);
    sections.net_itc = getAmount(/net itc[^0-9]*([\d,]+\.\d{1,2})/);
    sections.tax_payable = getAmount(/tax payable[^0-9]*([\d,]+\.\d{1,2})/);
    sections.tax_paid = getAmount(/tax paid[^0-9]*([\d,]+\.\d{1,2})/);

    return sections;
  }
};

export default function GST3BDataTableReader({ onProcessComplete }) {
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [ocrProgress, setOcrProgress] = useState('');
  const [ocrOutput, setOcrOutput] = useState('');
  const [parsedData, setParsedData] = useState(null);
  const [error, setError] = useState('');
  const [saveLoading, setSaveLoading] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const convertPDFToImages = async (file) => {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument(arrayBuffer).promise;
    const images = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      setOcrProgress(`Converting page ${i} of ${pdf.numPages}...`);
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
      setOcrProgress(`OCR page ${i + 1} of ${images.length}...`);
      const { data: { text } } = await Tesseract.recognize(
        images[i], 'eng',
        { logger: m => { if (m.status === 'recognizing text') setOcrProgress(`Page ${i + 1}: ${Math.round(m.progress * 100)}%`); } }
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
    setParsedData(null);
    setSaveSuccess(false);

    if(onProcessComplete) onProcessComplete(false);

    try {
      const images = await convertPDFToImages(uploadedFile);
      const extractedText = await performOCR(images);
      setOcrOutput(extractedText);
      updateGSTData(extractedText); 

      setOcrProgress('Parsing GST-3B data...');
      const data = GST3BParser.parse(extractedText);
      setParsedData(data);

      if (Object.values(data).every(v => v === null)) {
        setError("Could not extract GST data. OCR text may need cleanup.");
        if (onProcessComplete) onProcessComplete(false);
      } else {
        setOcrProgress('Parsing complete.');
        if (onProcessComplete) onProcessComplete(true);
      }
    } catch (err) {
      setError('Error: ' + err.message);
      if (onProcessComplete) onProcessComplete(false);
    } finally {
      setLoading(false);
    }
  };

  const saveToDatabase = async () => {
    if (!parsedData) return;
    setSaveLoading(true);
    setError('');
    try {
      const { error } = await supabase.from('gst3b').insert([parsedData]);
      if (error) throw error;
      setSaveSuccess(true);
      if(onProcessComplete) onProcessComplete(true);
    } catch (err) {
      setError('Save failed: ' + err.message);
    } finally {
      setSaveLoading(false);
    }
  };

  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-8">
      <div className="text-center mb-8">
        <div className="flex items-center justify-center w-12 h-12 rounded-full bg-black mx-auto mb-4">
          <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
          </svg>
        </div>
        <h2 className="text-3xl font-bold text-gray-900 mb-4">GST-3B Return Processor</h2>
        <p className="text-gray-600 max-w-2xl mx-auto">
          Upload your GST-3B return and extract tax compliance data automatically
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
                <span className="text-black">Click to upload</span> your GST-3B return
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

      {parsedData && (
        <div className="bg-gray-50 rounded-lg border border-gray-200 p-6">
          <h3 className="text-lg font-semibold text-gray-900 mb-4 flex items-center space-x-2">
            <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
            </svg>
            <span>Parsed GST-3B Data</span>
          </h3>
          <div className="bg-white border border-gray-300 rounded-lg p-4">
            <pre className="text-xs text-gray-700 overflow-auto">{JSON.stringify(parsedData, null, 2)}</pre>
          </div>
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
        </div>
      )}

      {saveSuccess && (
        <div className="mt-4 p-4 bg-green-50 border border-green-200 rounded-lg">
          <div className="flex items-center space-x-2">
            <svg className="w-5 h-5 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            <span className="text-green-800">Success! GST-3B data has been saved to your database.</span>
          </div>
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
            <span>Upload your GST-3B return in PDF or image format</span>
          </li>
          <li className="flex items-start space-x-2">
            <span className="w-2 h-2 bg-black rounded-full mt-2 flex-shrink-0"></span>
            <span>Ensure the document is clear and text is readable</span>
          </li>
          <li className="flex items-start space-x-2">
            <span className="w-2 h-2 bg-black rounded-full mt-2 flex-shrink-0"></span>
            <span>The system will automatically extract tax-related data fields</span>
          </li>
          <li className="flex items-start space-x-2">
            <span className="w-2 h-2 bg-black rounded-full mt-2 flex-shrink-0"></span>
            <span>Review the parsed data and save to the <code className="bg-gray-200 px-1 rounded">gst3b</code> database table</span>
          </li>
          <li className="flex items-start space-x-2">
            <span className="w-2 h-2 bg-black rounded-full mt-2 flex-shrink-0"></span>
            <span>Wait for processing to complete before proceeding</span>
          </li>
        </ul>
      </div>
 

 
    </div>
  );
}

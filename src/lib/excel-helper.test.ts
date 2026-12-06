import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { parseExcelOrCsv, autoDetectColumns, generateErrorReportCsv } from './excel-helper';

describe('excel-helper', () => {
  it('autoDetectColumns detects English and Bengali address & contact variants', () => {
    const mapping = autoDetectColumns([
      'Full Name',
      'Mobile Number',
      'Customer Tags',
      'Email Address',
      'Full Address',
    ]);
    expect(mapping.name).toBe('Full Name');
    expect(mapping.phone).toBe('Mobile Number');
    expect(mapping.tags).toBe('Customer Tags');
    expect(mapping.email).toBe('Email Address');
    expect(mapping.address).toBe('Full Address');

    const bengaliMapping = autoDetectColumns(['নাম', 'মোবাইল', 'ঠিকানা বিবরণ', 'ট্যাগ']);
    expect(bengaliMapping.name).toBe('নাম');
    expect(bengaliMapping.phone).toBe('মোবাইল');
    expect(bengaliMapping.address).toBe('ঠিকানা বিবরণ');
    expect(bengaliMapping.tags).toBe('ট্যাগ');
  });

  it('parses XLSX buffer with Bengali & English addresses, optional empty addresses, and duplicates', () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['Name', 'Phone Number', 'Address', 'Tags'],
      ['সুমন মণ্ডল', '9876543210', 'সত্যনারায়ণপুর বাজার, দক্ষিণ ২৪ পরগনা', 'Customer, VIP'],
      ['Suman Mandal', '9876501234', 'Satyanarayanpur Bazar, West Bengal', 'Farmer'],
      ['Rina', '919876512345', '', 'New Customer'],
      ['Rahul Duplicate', '9876543210', 'Kolkata', 'Customer'],
      ['Bad Number', '12345', 'Test Address', 'Tester'],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

    const result = parseExcelOrCsv(buf);
    expect(result.validCount).toBe(3);
    expect(result.duplicateCount).toBe(1);
    expect(result.invalidCount).toBe(1);
    expect(result.records[0].phone).toBe('+919876543210');
    expect(result.records[0].address).toBe('সত্যনারায়ণপুর বাজার, দক্ষিণ ২৪ পরগনা');
    expect(result.records[0].tags).toEqual(['Customer', 'VIP']);
    expect(result.records[1].phone).toBe('+919876501234');
    expect(result.records[1].address).toBe('Satyanarayanpur Bazar, West Bengal');
    expect(result.records[2].phone).toBe('+919876512345');
    expect(result.records[2].address).toBeUndefined();
    expect(result.records[2].valid).toBe(true);

    const csvReport = generateErrorReportCsv(result.invalidRecords);
    expect(csvReport).toContain('Row Number');
    expect(csvReport).toContain('Duplicate phone number');
    expect(csvReport).toContain('Phone number must be between');
  });

  it('imports valid contacts from CSV even when address column is completely missing', () => {
    const csv = 'phone,name,tags\n9876543210,Suman,VIP\n';
    const result = parseExcelOrCsv(csv);
    expect(result.validCount).toBe(1);
    expect(result.records[0].phone).toBe('+919876543210');
    expect(result.records[0].address).toBeUndefined();
  });
});

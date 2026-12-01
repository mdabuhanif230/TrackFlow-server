import { asyncHandler } from '../utils/asyncHandler.js';
import { sendSuccess } from '../utils/apiResponse.js';
import {
  getFinancialDashboard as getDashboardRecord,
  getFinancialReport as getReportRecord,
} from '../services/finance.service.js';

export const getFinancialDashboard = asyncHandler(async (req, res) => {
  const result = await getDashboardRecord(req);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Financial dashboard retrieved successfully',
    data: result,
  });
});

export const getFinancialReport = asyncHandler(async (req, res) => {
  const result = await getReportRecord(req, req.validatedQuery || req.query);
  if (result.isCsv) {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
    return res.status(200).send(result.csv);
  }

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Financial report generated successfully',
    data: {
      reportType: result.reportType,
      headers: result.headers,
      rows: result.rows,
    },
    meta: result.meta,
  });
});

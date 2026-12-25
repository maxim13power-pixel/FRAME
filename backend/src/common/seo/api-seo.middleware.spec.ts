import type { NextFunction, Request, Response } from 'express';
import { apiSeoMiddleware } from './api-seo.middleware';

function makeResponse() {
  const res = {
    headers: {} as Record<string, string>,
    setHeader: jest.fn(),
    status: jest.fn(),
    type: jest.fn(),
    send: jest.fn(),
  };
  res.setHeader.mockImplementation((name: string, value: string) => {
    res.headers[name] = value;
  });
  res.status.mockReturnValue(res);
  res.type.mockReturnValue(res);
  res.send.mockReturnValue(res);
  return res;
}

describe('apiSeoMiddleware', () => {
  it('вешает noindex на ответы API и пропускает обычный запрос дальше', () => {
    const req = { method: 'GET', path: '/health' } as Request;
    const res = makeResponse();
    const next = jest.fn() as NextFunction;

    apiSeoMiddleware(req, res as unknown as Response, next);

    expect(res.headers['X-Robots-Tag']).toBe('noindex, nofollow');
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.send).not.toHaveBeenCalled();
  });

  it('отдаёт /robots.txt с запретом обхода API без вызова Nest-роутинга', () => {
    const req = { method: 'GET', path: '/robots.txt' } as Request;
    const res = makeResponse();
    const next = jest.fn() as NextFunction;

    apiSeoMiddleware(req, res as unknown as Response, next);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.type).toHaveBeenCalledWith('text/plain');
    expect(res.send).toHaveBeenCalledWith('User-agent: *\nDisallow: /\n');
    expect(next).not.toHaveBeenCalled();
  });

  it('не подменяет POST /robots.txt ответом robots.txt', () => {
    const req = { method: 'POST', path: '/robots.txt' } as Request;
    const res = makeResponse();
    const next = jest.fn() as NextFunction;

    apiSeoMiddleware(req, res as unknown as Response, next);

    expect(res.headers['X-Robots-Tag']).toBe('noindex, nofollow');
    expect(res.send).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });
});

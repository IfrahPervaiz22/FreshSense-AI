import { toast } from 'sonner';

const SUCCESS_STYLE = {
  background: '#F4F7F4',
  border: '1px solid #C6DFCD',
  color: '#18241D',
};

const ERROR_STYLE = {
  background: '#FDF2F2',
  border: '1px solid #F0D0D0',
  color: '#8F2424',
};

export function notifySuccess(message: string, id: string): void {
  toast.success(message, {
    id: `success:${id}`,
    duration: 4000,
    style: SUCCESS_STYLE,
  });
}

export function notifyError(error: Error): void {
  toast.error(error.message, {
    id: `error:${error.message}`,
    duration: 4000,
    style: ERROR_STYLE,
  });
}

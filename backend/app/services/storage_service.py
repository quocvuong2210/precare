# backend/app/services/storage_service.py
import io
import uuid
import os
from datetime import timedelta
from minio import Minio
from minio.error import S3Error
from app.core.config import settings


class MinioStorageService:
    def __init__(self):
        # Tự động lấy cấu hình từ config/env
        self.endpoint = settings.MINIO_ENDPOINT
        self.public_endpoint = getattr(settings, "MINIO_PUBLIC_ENDPOINT", "") or self.endpoint
        self.region = getattr(settings, "MINIO_REGION", "us-east-1")
        self.access_key = settings.MINIO_ACCESS_KEY
        self.secret_key = settings.MINIO_SECRET_KEY
        self.secure = settings.MINIO_SECURE
        # Bucket mặc định theo API contract: precare-paraclinical-docs
        self.bucket_name = getattr(settings, "MINIO_BUCKET_NAME", "precare-paraclinical-docs")

        self.client = Minio(
            endpoint=self.endpoint,
            access_key=self.access_key,
            secret_key=self.secret_key,
            secure=self.secure
        )
        # Client chuyên ký Presigned URL bằng public endpoint (trình duyệt truy cập từ ngoài Docker)
        # Truyền region cố định để MinIO SDK ký offline, không gọi HTTP tới localhost:9000 từ trong container
        self.public_client = Minio(
            endpoint=self.public_endpoint,
            access_key=self.access_key,
            secret_key=self.secret_key,
            secure=self.secure,
            region=self.region
        )
        host, separator, port = self.public_endpoint.partition(":")
        self.emulator_client = self.public_client
        if settings.MINIO_ALLOW_ANDROID_EMULATOR_PREVIEW and host in ("localhost", "127.0.0.1"):
            self.emulator_client = Minio(
                endpoint=f"10.0.2.2{separator}{port}",
                access_key=self.access_key,
                secret_key=self.secret_key,
                secure=self.secure,
                region=self.region,
            )
        self._ensure_bucket_exists()

    def _ensure_bucket_exists(self):
        """Khởi tạo Bucket Private nếu chưa tồn tại"""
        try:
            if not self.client.bucket_exists(self.bucket_name):
                self.client.make_bucket(self.bucket_name)
        except Exception as e:
            # Ghi log nếu gặp lỗi kết nối storage
            print(f"[MinIO] Cảnh báo khởi tạo Bucket: {e}")

    def upload_raw_file(
        self,
        file_bytes: bytes,
        patient_id: uuid.UUID,
        pregnancy_profile_id: uuid.UUID,
        file_uuid: uuid.UUID,
        original_filename: str,
        content_type: str
    ) -> str:
        """
        Lưu trữ file gốc với quy ước định danh bất biến (Immutable Storage Key):
        paraclinical-documents/{patient_id}/{pregnancy_profile_id}/{file_uuid}.{ext}
        """
        ext = os.path.splitext(original_filename)[1].lower()
        if not ext:
            if "pdf" in content_type:
                ext = ".pdf"
            elif "png" in content_type:
                ext = ".png"
            else:
                ext = ".jpg"

        storage_key = f"paraclinical-documents/{patient_id}/{pregnancy_profile_id}/{file_uuid}{ext}"
        data_stream = io.BytesIO(file_bytes)
        file_size = len(file_bytes)

        self.client.put_object(
            bucket_name=self.bucket_name,
            object_name=storage_key,
            data=data_stream,
            length=file_size,
            content_type=content_type
        )
        return storage_key

    def upload_clinical_report_pdf(
        self,
        file_bytes: bytes,
        patient_id: uuid.UUID,
        pregnancy_profile_id: uuid.UUID,
        report_uuid: uuid.UUID,
    ) -> str:
        """
        Lưu trữ báo cáo PDF lâm sàng lên MinIO/S3 với key bất biến:
        clinical-reports/{patient_id}/{pregnancy_profile_id}/{report_uuid}.pdf
        """
        storage_key = f"clinical-reports/{patient_id}/{pregnancy_profile_id}/{report_uuid}.pdf"
        data_stream = io.BytesIO(file_bytes)
        self.client.put_object(
            bucket_name=self.bucket_name,
            object_name=storage_key,
            data=data_stream,
            length=len(file_bytes),
            content_type="application/pdf",
        )
        return storage_key

    def list_clinical_report_pdfs(
        self,
        patient_id: uuid.UUID,
        pregnancy_profile_id: uuid.UUID,
    ) -> list[dict]:
        """Liệt kê các báo cáo PDF đã lưu trên MinIO/S3 theo hồ sơ thai kỳ."""
        prefix = f"clinical-reports/{patient_id}/{pregnancy_profile_id}/"
        objects = self.client.list_objects(self.bucket_name, prefix=prefix, recursive=True)
        items = []
        for obj in objects:
            if not obj.object_name.endswith(".pdf"):
                continue
            filename = os.path.basename(obj.object_name)
            report_id = os.path.splitext(filename)[0]
            items.append(
                {
                    "report_id": report_id,
                    "storage_key": obj.object_name,
                    "file_size_bytes": int(obj.size or 0),
                    "created_at": obj.last_modified,
                }
            )
        items.sort(key=lambda x: x["created_at"], reverse=True)
        return items

    def generate_presigned_view_url(
        self, storage_key: str, expires_in_seconds: int = 1800, android_emulator: bool = False
    ) -> str:
        """Sinh Presigned URL truy cập riêng tư có chữ ký HMAC (mặc định 30 phút) bằng public endpoint"""
        client = self.emulator_client if android_emulator else self.public_client
        return client.get_presigned_url(
            method="GET",
            bucket_name=self.bucket_name,
            object_name=storage_key,
            expires=timedelta(seconds=expires_in_seconds)
        )

    def get_file_bytes(self, storage_key: str) -> bytes:
        """Tải dữ liệu nhị phân của file từ Object Storage để phục vụ xử lý ngầm trong worker"""
        response = None
        try:
            response = self.client.get_object(self.bucket_name, storage_key)
            return response.read()
        except Exception as e:
            raise RuntimeError(f"Lỗi tải file từ MinIO: {e}")
        finally:
            if response:
                response.close()
                response.release_conn()

    def delete_file(self, storage_key: str) -> bool:
        """Xóa file khỏi Object Storage khi người dùng hủy bỏ hoặc xóa file nhầm"""
        try:
            self.client.remove_object(self.bucket_name, storage_key)
            return True
        except S3Error:
            return False


storage_service = MinioStorageService()

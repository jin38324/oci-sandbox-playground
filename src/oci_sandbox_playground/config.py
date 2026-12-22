import configparser
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit

import oci
from fastapi import HTTPException, Request
from oci.generative_ai_sandbox import GenerativeAiSandboxClient
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

class Project(BaseModel):
    name: str
    project_id: str


class Config(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    profile: str = Field(default="DEFAULT", min_length=1)
    region: str = Field(default="us-chicago-1", pattern=r"^[a-z0-9-]+$")
    project_id: str = ""
    endpoint: str = ""
    projects: list[Project] = []

    @field_validator("endpoint")
    @classmethod
    def https_only(cls, endpoint):
        if endpoint:
            parts = urlsplit(endpoint)
            if (parts.scheme != "https" or not parts.hostname or parts.username is not None
                    or parts.query or parts.fragment):
                raise ValueError("请输入 HTTPS 服务地址，不能包含凭证、查询参数或片段")
        return endpoint.rstrip("/")

    @property
    def service_endpoint(self):
        return self.endpoint or f"https://inference.generativeai.{self.region}.oci.oraclecloud.com"

    def public(self):
        ini = configparser.ConfigParser(interpolation=None)
        try:
            ini.read(Path.home() / ".oci" / "config", encoding="utf-8-sig")
            profiles = ini.sections()
        except (OSError, configparser.Error, UnicodeError):
            profiles = []
        return {**self.model_dump(), "profiles": list(dict.fromkeys(["DEFAULT", *profiles, self.profile]))}

    def save(self, path: Path):
        # Readers must never see a partially written configuration.
        with NamedTemporaryFile("w", dir=path.parent, encoding="utf-8", delete=False) as file:
            file.write(self.model_dump_json(indent=2) + "\n")
        Path(file.name).replace(path)


def load_config(path: Path) -> Config:
    if not path.exists():
        return Config()
    try:
        return Config.model_validate_json(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValidationError, UnicodeError) as exc:
        raise HTTPException(400, "无法读取 config.local.json，请检查文件格式或重新保存配置") from exc


def current_config(request: Request) -> Config:
    return load_config(request.app.state.config_path)


def create_client(config: Config):
    params = oci.config.from_file(profile_name=config.profile)
    params["region"] = config.region
    return GenerativeAiSandboxClient(
        config=params, service_endpoint=config.service_endpoint,
        retry_strategy=oci.retry.NoneRetryStrategy(),
        timeout=(10, 120),
    )

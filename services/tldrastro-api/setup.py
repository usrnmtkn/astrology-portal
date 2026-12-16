"""Build the pinned C binding offline, without selecting a host libswe."""
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile

from setuptools import Extension, setup
from setuptools.command.build_ext import build_ext


class BuildSwiss(build_ext):
    def build_extensions(self):
        archive = Path(__file__).parent / "vendor" / "sources.zip"
        if sha256(archive.read_bytes()).hexdigest() != "6f7061e1dc98ff9d910072aca007a506a32da57d1fdc482d57909e8d9458f77c":
            raise RuntimeError("Swiss source archive mismatch")
        folder = Path(self.build_temp) / "swiss"
        folder.mkdir(parents=True, exist_ok=True)
        with ZipFile(archive) as sources:
            for name in sources.namelist():
                if Path(name).name != name or Path(name).suffix not in (".c", ".h"):
                    raise RuntimeError("Unexpected source file")
                (folder / name).write_bytes(sources.read(name))
        # v3 no longer exports these v2-only constants. The application uses none.
        binding = folder / "pyswisseph.c"
        obsolete = ("SE_FNAME_DFT2", "SIMULATE_VICTORVB", "SE_TIDAL_MOSEPH")
        lines = binding.read_text().splitlines(keepends=True)
        keep = [line for line in lines
                if not ("PyModule_Add" in line and any(k in line for k in obsolete))]
        if len(lines) - len(keep) != len(obsolete):
            raise RuntimeError("Unexpected Python binding source")
        binding.write_text("".join(keep))
        ext = self.extensions[0]
        ext.sources = sorted(str(p) for p in folder.glob("*.c"))
        ext.include_dirs.append(str(folder))
        super().build_extensions()


setup(
    ext_modules=[Extension("swisseph", sources=[], define_macros=[
        ("PYSWE_USE_SWEPHELP", "0"), ("SE3_NOBUILTIN", "1")
    ])],
    cmdclass={"build_ext": BuildSwiss},
)

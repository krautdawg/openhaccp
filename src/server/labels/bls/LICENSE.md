# Bundeslebensmittelschlüssel (BLS) 4.0

The file `bls-4.0.csv.gz` in this folder is **not** covered by the AGPL. It is licensed under
[Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/legalcode.de).

Attribution:

> Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0 - Deutsche Nährstoffdatenbank. Karlsruhe.
> DOI: [10.25826/Data20251217-134202-0](https://doi.org/10.25826/Data20251217-134202-0)

Download of the original: <https://blsdb.de/download>

Changes made for OpenHACCP:

- other format: the worksheet `BLS_4_0_Daten_2025_DE.xlsx` became a compressed CSV file (UTF-8, LF)
- shortened: code, German and English name and 12 of the components (`FAT`, `FASAT`, `CHO`, `SUGAR`, `PROT625`, `NACL`,
  `FIBT`, `POLYL`, `ALC`, `OA`, `WATER`, `ENERCJ`), without the columns on the origin of the data
- all 7,140 foods are included and the values are unchanged, including the marks `-`, `TR`, `<LOD` and `<LOQ`

The Max Rubner-Institut does not endorse OpenHACCP and is not involved in it.

| File | SHA-256 |
|---|---|
| original `BLS_4_0_Daten_2025_DE.xlsx` | `524bbefe25b691f5cb3de7a9f3e27fa2967aebfeabf217d99414ba7806e78c60` |
| `bls-4.0.csv.gz` | `f204260ec85d254598a1b9aeca9c739a782ec4f0474034be9ea8b56aeb281d02` |

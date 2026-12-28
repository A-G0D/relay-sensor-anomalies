## Data credit

[Gas Turbine CO and NOx Emission Data Set](https://doi.org/10.24432/C5WC95)
(2019), UCI Machine Learning Repository, ID 551.
Released under [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/).
No endorsement is implied. The same credit and license apply to example data in reports and screenshots.

The CSV concatenates gt_2011.csv through gt_2015.csv in source order with normalized
line breaks, one header, and an added numeric sample key YYYYNNNN where NNNN is
the one-based position within the year. These hourly aggregates have no published
row timestamps. A lag counts rows, even where operating periods could have gaps.
The in-memory challenge modifies selected measurements and is marked separately.
There are no source fault labels.

Reproduce from the repository root using Python 3.

```sh
curl -fL 'https://archive.ics.uci.edu/static/public/551/gas+turbine+co+and+nox+emission+data+set.zip' -o /tmp/gt.zip
python3 tools/prepare.py /tmp/gt.zip
sha256sum data/turbine.csv
```

Archive SHA-256 is checked in the script. CSV SHA-256 is
`81529b58248fbb52e97907e18adfdb8248981999643a371be1b8fa71cc79d03d`.

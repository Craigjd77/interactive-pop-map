import pandas as pd
import json
from pathlib import Path

root = Path(__file__).parent

county_df = pd.read_csv(root / 'minoritymajority.csv', dtype={'FIPS': str})
county_df['FIPS'] = county_df['FIPS'].str.zfill(5)
county_df['county'] = county_df['CTYNAME'].str.replace(' County', '', regex=False)
county_df['population'] = county_df['TOT_POP']
county_df['state_fips'] = county_df['FIPS'].str[:2]

state_abbr = {
    'Alabama': 'AL','Alaska': 'AK','Arizona': 'AZ','Arkansas': 'AR','California': 'CA','Colorado': 'CO','Connecticut': 'CT','Delaware': 'DE','District of Columbia': 'DC','Florida': 'FL','Georgia': 'GA','Hawaii': 'HI','Idaho': 'ID','Illinois': 'IL','Indiana': 'IN','Iowa': 'IA','Kansas': 'KS','Kentucky': 'KY','Louisiana': 'LA','Maine': 'ME','Maryland': 'MD','Massachusetts': 'MA','Michigan': 'MI','Minnesota': 'MN','Mississippi': 'MS','Missouri': 'MO','Montana': 'MT','Nebraska': 'NE','Nevada': 'NV','New Hampshire': 'NH','New Jersey': 'NJ','New Mexico': 'NM','New York': 'NY','North Carolina': 'NC','North Dakota': 'ND','Ohio': 'OH','Oklahoma': 'OK','Oregon': 'OR','Pennsylvania': 'PA','Rhode Island': 'RI','South Carolina': 'SC','South Dakota': 'SD','Tennessee': 'TN','Texas': 'TX','Utah': 'UT','Vermont': 'VT','Virginia': 'VA','Washington': 'WA','West Virginia': 'WV','Wisconsin': 'WI','Wyoming': 'WY','Puerto Rico': 'PR'
}

state_pop = (
    county_df.groupby('STNAME')['population']
    .sum()
    .reset_index()
    .rename(columns={'STNAME': 'state', 'population': 'population'})
)
state_pop['postal'] = state_pop['state'].map(state_abbr)
state_pop = state_pop[state_pop['postal'].notna()]

county_records = county_df[['FIPS', 'STNAME', 'county', 'population']].copy()
county_records = county_records.rename(columns={'FIPS': 'fips', 'STNAME': 'state'})

with open(root / 'state-populations.json', 'w') as f:
    json.dump(state_pop.to_dict(orient='records'), f, indent=2)

with open(root / 'county-populations.json', 'w') as f:
    json.dump(county_records.to_dict(orient='records'), f)

print('Wrote', len(state_pop), 'states and', len(county_records), 'counties')

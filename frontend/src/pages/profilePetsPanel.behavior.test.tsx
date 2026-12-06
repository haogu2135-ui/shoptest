import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import ProfilePetsPanel from './profilePetsPanel';

describe('ProfilePetsPanel pet-domain lifecycle & restock actions', () => {
  const t = (key: string, params?: Record<string, string | number>) => (
    params ? `${key}:${JSON.stringify(params)}` : key
  );

  it('renders derived life-stage badge and restock action navigating to /pet-finder', () => {
    const navigate = jest.fn();
    render(
      <ProfilePetsPanel
        handleDeletePet={jest.fn()}
        navigate={navigate}
        openPetModal={jest.fn()}
        openPetShoppingPath={jest.fn()}
        petCompletenessText="Ready"
        petProfileFocus={null}
        petProfileFocusText="Focus"
        petProfileProgress={100}
        petProfiles={[
          {
            id: 5,
            name: 'Milo',
            petType: 'CAT',
            breed: 'British Shorthair',
            birthday: '2023-04-01',
            weight: 4.5,
            size: 'SMALL',
          },
        ]}
        petSizeLabel={(value) => String(value || 'unset')}
        petTypeLabel={(value) => String(value || 'unset')}
        petsMissingBirthdayCount={0}
        petsMissingFitCount={0}
        profilePetShoppingFocus={null}
        t={t}
      />,
    );

    expect(screen.getByText('petDomain.lifeStages.ADULT')).toBeInTheDocument();
    const restockBtn = screen.getByRole('button', { name: 'petDomain.restockAction: Milo' });
    fireEvent.click(restockBtn);
    expect(navigate).toHaveBeenCalledWith('/pet-finder');
  });
});
